# WhatsApp Business profile settings

Administrators open **WhatsApp profile** in the CRM navigation. Choose an active
brand with a configured WhatsApp phone number ID. The CRM reads the current Meta
profile and saves only edited fields after explicit confirmation. It does not
rename the brand, change display name or verification, configure messaging,
modify office hours, change webhooks, or store a separate local profile.

## Deployment configuration

- Existing `WHATSAPP_ACCESS_TOKEN`: a server-side token valid for that phone
  number with `whatsapp_business_management`. Continue the existing
  `whatsapp_business_messaging` permission for messaging.
- Existing `META_GRAPH_VERSION`, default `v23.0`. The editor conservatively
  limits description to 256 characters for compatibility with the existing
  API version.
- New `META_APP_ID`: matching Meta App ID, on the web service only. Required
  for profile photo edits. The token must be granted by an app user with an
  Administrator or Developer role on the app. No other new permission is
  documented for the resumable upload endpoint.
- Production must not be in `DRY_RUN_SEND=true` mode for edits. Never share or
  commit the token. No database migration, webhook subscription or worker
  configuration change is required.

The profile endpoint is GET/POST `/{phone_number_id}/whatsapp_business_profile`.
Image upload uses POST `/{app_id}/uploads`, then POST against the returned upload
session with `file_offset: 0`. The photo is applied only through the Meta-returned
`profile_picture_handle`. This CRM accepts JPEG or PNG up to 5 MB. It does not
accept client-supplied upload handles or phone IDs.

Meta references:
- https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account-to-number-current-status/whatsapp_business_profile/
- https://developers.facebook.com/docs/graph-api/reference/whats-app-business-profile-sanitized/
- https://developers.facebook.com/docs/graph-api/reference/application/uploads
- https://www.postman.com/meta/whatsapp-business-platform/request/jruartu/resumable-upload-upload-file-data

## Verification

The unit suite mocks Meta, tests both API methods and admin role restrictions,
checks field-only mutation and signed upload session, stale edits, dry-run mode
and credential sanitization. Browser tests intercept the API and validate
navigation, confirmation, rendering and agent access. Do not test a live write
with placeholder business details. After deployment, verify the **read** of the
actual business profile first, then save only real user-authorized edits.
