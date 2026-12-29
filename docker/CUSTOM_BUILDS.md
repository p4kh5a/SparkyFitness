# Fork builds

Only ready-to-test commits on `integration/upstream-*` or
`integration/candidate-*` trigger **Custom fork CI**. Full package validation,
unit/regression tests (without duplicate coverage generation), Garmin tests and
database migration checks run first. The same run calls Docker and Android build
workflows only when every required validation job succeeds. Superseded candidate
runs are cancelled. Use **Re-run failed jobs** instead of pushing empty commits
when a transient failure occurs.

The fork's `main` stays an exact upstream mirror. In the fork settings, disable
all upstream workflows rather than modifying upstream workflow files. Keep only
`custom-ci.yml`, `custom-docker-build.yml`, and `custom-android-build.yml`
enabled. After an upstream sync, check for newly introduced workflows.

An authorized maintainer can apply this repository-wide allowlist using GitHub CLI:

```sh
repo=p4kh5a/SparkyFitness
gh workflow list --repo "$repo" --all --limit 1000 --json id,path,state \
  --jq '.[] | select(.state == "active" and (.path | test("/custom-(ci|docker-build|android-build)\\.yml$") | not)) | .id' |
while IFS= read -r id; do
  gh workflow disable "$id" --repo "$repo" || exit 1
done
```

Docker images for frontend, server and Garmin use a common full commit tag
(`sha-<40-character SHA>`), not `latest`. Both amd64 and arm64 remain supported.
Check every CI and build job for the same commit, then fast-forward
`integration/garmin-workflow` to that exact approved commit. Promotion does not
trigger a second build; none of these workflows deploys to an existing server.
The registry may require authentication.

For an existing installation with all three services, the optional
`docker-compose.custom.yml` file overrides only the image names. Do not copy
a new upstream compose file over an existing installation. Back up PostgreSQL
and the current compose/.env configuration before an update.

```sh
export SPARKY_CUSTOM_TAG=sha-<tested-commit>
docker compose -f docker-compose.yml -f docker-compose.custom.yml pull
docker compose -f docker-compose.yml -f docker-compose.custom.yml up -d
```

Use the actual base compose filename. The override assumes the existing
Garmin service is enabled and named `sparkyfitness-garmin`. Keep the override
in place on subsequent compose commands until intentionally rolling back.

The Android workflow builds a signed ARM64 phone APK (not a Play Store bundle). The version code advances with the candidate CI run number in a higher reserved range for in-place updates.
The signed APK and SHA-256 checksum are uploaded as a 30-day Actions artifact.

- Without signing secrets, the isolated `com.sparkyapps.sparkyfitness.p4kh5a.preview`
  package is signed using a fresh runner-only key. A subsequent preview is
  not an in-place update; uninstall the previous **preview app only**. Do not
  use a preview to store irreplaceable local data.
- For an updatable custom app, configure all four repository Actions secrets:
  `CUSTOM_ANDROID_KEYSTORE_BASE64`, `CUSTOM_ANDROID_KEY_ALIAS`,
  `CUSTOM_ANDROID_STORE_PASSWORD`, and `CUSTOM_ANDROID_KEY_PASSWORD`. Keep the
  private signing key and passwords backed up securely outside the public
  repository. The release identity is `com.sparkyapps.sparkyfitness.p4kh5a`.
  Reuse the same key on every release build; do not use the official app's key.
- The official app remains separate; official verified NFC links are disabled
  in both fork variants. The normal custom URL scheme is shared with upstream
  for backend sign-in compatibility; parallel installations may need extra care
  with external sign-in/deep links.
- No APK is attached to an official SparkyFitness release, and no APK is sent
  to Google Play by these workflows.

## Garmin strength workflow

- Search your library as usual to see exact, normalized, approximate or
  unmatched Garmin catalog compatibility. In the Garmin catalog tab, search
  the installed SDK's native exercise names and select only the ones you need.
  Selection imports or reuses one library exercise, not the entire catalog;
  native imports carry the SDK category/exercise identity.
- In the preset editor, set each exercise's Garmin rest override to LAP
  (manual) or Off; leaving it unset retains the existing numeric rest.
- Use Send to Garmin once. For a uniquely named existing Garmin workout the
  initial send adopts that workout, otherwise it creates one and schedules
  it. Subsequent sends use the stored Garmin workout ID, including after a
  rename. Use Update linked Garmin workout to update it without changing the
  calendar. The Garmin account must have a verified identity. An ambiguous
  name, missing linked workout, or changed account is refused rather than
  uploading a fallback.
- After Garmin Connect receives the activity from the watch and Sparky syncs
  it, open the workout from the diary (web) or workout history (Android).
  Review and update existing preset preloads measured repetitions and weight
  for matched exercises; it does not edit the diary. Review and save the
  proposed template, then use Update linked Garmin workout. Unmatched or
  unperformed exercises stay in the template. An omitted or zero Garmin
  weight is not allowed to erase a planned nonzero load.
- The Garmin exercise catalog is the complete catalog bundled in the pinned
  Python SDK, not a live Garmin Connect or individual-watch catalog. Actual
  watch synchronization and manual LAP behavior need a device acceptance test.
- If an initial send timed out, retry under the same preset name before
  renaming it. The server records the name before attempting the write.
  A deleted or differently linked Garmin workout is not recreated silently.

## Deployment and rollback

From the existing Docker Compose directory, keep the current .env, compose,
database container and named volumes. Before changing images, make an
access-controlled database backup and verify that it is readable:

```sh
umask 077
mkdir -p backups
stamp=$(date +%Y%m%d-%H%M%S)
docker compose exec -T sparkyfitness-db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "backups/sparkyfitness-$stamp.dump"
test -s "backups/sparkyfitness-$stamp.dump"
docker compose exec -T sparkyfitness-db pg_restore -l < "backups/sparkyfitness-$stamp.dump" >/dev/null
docker compose images > "backups/images-$stamp.txt"
```

Use the override and tested commit tag as above. Check `docker compose ps`,
server logs, and the health endpoint before using the applications. To roll
back images, use the previous tested commit tag in the same override and
run pull/up again. The new migrations only add nullable fields and indexes;
they do not delete the diary. Do not run `down -v`. Keep the backup for a
database recovery if one is needed; do not restore it merely to roll back
images, as that would lose workouts recorded after it was made.

### Optional Garmin workout details on Strava

In the web app, Settings → External providers → Strava, choose **Connect with workout updates** and grant activity write permission. Existing read-only connections remain read-only. Choose **Disable workout updates** (or disconnect Strava) to stop future writes without interrupting the read-only import. To revoke the external OAuth grant itself, use Strava settings. Existing descriptions are not deleted on disable.

During live Garmin or Strava sync, only existing Strava strength activities explicitly identified as recorded on Garmin are eligible. The start must match within 60 seconds and elapsed duration within 60 seconds or 5%; ambiguous cases are skipped. The app writes exercise names, completed logged sets, repetitions, kilograms and total volume into one marked description section, preserving other notes and custom titles. Generic titles can be replaced by the workout name. Owner edits of Garmin workout sessions also attempt a refresh after saving; if that attempt is skipped or fails, the next sync covering that day retries; delayed activities are retried on later syncs covering the same day. No new Strava activity is created. If older workouts are edited, explicitly sync their date range. Raw-data replay never writes to Strava. 401/403/429 errors stop further writes for that sync; reconnect or retry later as appropriate. Verify that Strava activity privacy is appropriate before opting in.
