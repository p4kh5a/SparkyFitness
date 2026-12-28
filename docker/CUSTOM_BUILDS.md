# Fork builds

The `integration/garmin-workflow` branch in `p4kh5a/SparkyFitness` has three
independent, push-triggered workflows: Custom fork CI, Custom fork Docker build,
and Custom fork Android build. They do not run on the upstream main branch
and never deploy to an existing server. Enable Actions on the fork if needed.

Docker images for frontend, server and Garmin use a common full commit tag
(`sha-<40-character SHA>`), not `latest`. Build jobs run independently of tests so
a built image is **not** a release approval. Check every CI and build job for
the same commit before using the images. The registry may require authentication.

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

The Android workflow builds a signed ARM64 phone APK (not a Play Store bundle).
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
