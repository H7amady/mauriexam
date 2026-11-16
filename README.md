# MauriExam

## Personalized revision PDFs (pilot)

The private PDF download is disabled by default. The initial allowlist contains only
`cnss-gestionnaire-rh` and `cnss-gestionnaire-rh-fr`. Each generated file is watermarked
with the active candidate account and served through a ten-minute signed URL.

Preview changes without writing:

```powershell
node scripts/enable-revision-pdf.mjs --track all
```

After Storage/Firestore rules, Functions, and candidate Hosting are deployed, add `--apply`.
Rollback uses `--apply --disable` and does not delete artifacts. The Functions runtime
service account needs `iam.serviceAccounts.signBlob`, and the project needs a default bucket.
