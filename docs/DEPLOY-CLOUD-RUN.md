# Putting Hostel Loop online (Google Cloud Run)

This puts the app on a web address (`https://…run.app`) that phones and tablets can open from anywhere. It runs in the hostel's own Google Cloud account, next to its Sheets and Drive.

You need: the hostel's Google account, a Google Cloud project with billing switched on (Cloud Run's free tier normally covers staff use), and about 20 minutes.

## 1. Open Cloud Shell

Go to <https://console.cloud.google.com>, pick the **Hostel Loop** project (create it if you haven't), and press the **Cloud Shell** button (top right, `>_`). A terminal opens in the browser — nothing to install.

## 2. Get the code and choose a region

```bash
git clone <the Hostel Loop repository address> hostel-loop
cd hostel-loop
gcloud config set run/region asia-south1   # Mumbai — closest to Bangalore
```

## 3. Make a private place for the setup file

The setup wizard keeps one small, encrypted file (`install.json`). It must survive restarts, so it lives in a Cloud Storage bucket:

```bash
BUCKET=hostel-loop-config-$(gcloud config get-value project)
gcloud storage buckets create gs://$BUCKET --location=asia-south1 --uniform-bucket-level-access
```

## 4. Make the app's secret

```bash
SECRET=$(openssl rand -base64 48)
echo "Keep this safe: $SECRET"
```

Write it down somewhere safe (a password manager). If it is lost, setup has to be done again.

## 5. Deploy

```bash
gcloud run deploy hostel-loop \
  --source . \
  --allow-unauthenticated \
  --max-instances 1 \
  --memory 1Gi \
  --set-env-vars "SESSION_SECRET=$SECRET,HL_CONFIG_DIR=/config" \
  --add-volume name=config,type=cloud-storage,bucket=$BUCKET \
  --add-volume-mount volume=config,mount-path=/config
```

- `--max-instances 1`: Hostel Loop writes to Google Sheets through one writer at a time. One instance is plenty for hundreds of staff.
- `--allow-unauthenticated`: the web page is reachable; every screen still needs a Staff ID and PIN.

When it finishes it prints the **Service URL** (`https://hostel-loop-….run.app`). Tell the app its own address so the setup link is printed correctly:

```bash
URL=$(gcloud run services describe hostel-loop --format='value(status.url)')
gcloud run services update hostel-loop --update-env-vars "HL_PUBLIC_URL=$URL"
```

## 6. Find the setup link

```bash
gcloud run services logs read hostel-loop --limit 50 | grep "/api/setup/enter"
```

Open that link. The setup wizard walks you through the rest (Google key → Sign in with Google → create spreadsheets → your admin account → try it → go live). In step 1, the address to paste into Google is shown in the wizard — it will start with your Service URL.

## Updating later

From the same Cloud Shell folder: `git pull` then the same `gcloud run deploy …` command. Records are in Google Sheets and the setup file is in the bucket, so nothing is lost.

## What it costs

Cloud Run bills only while requests are handled; with `--max-instances 1` and staff-sized use it normally stays within the free tier (2 million requests, 180,000 vCPU-seconds and 360,000 GiB-seconds a month; anything above is charged). Set a budget alert in Google Cloud Billing before sharing the address. The first save after a quiet spell takes a few seconds longer while the app wakes up. Google Sheets and Drive use the hostel account's normal storage.

## Limits to know (honest)

Google Sheets is the database by design. It comfortably handles a hostel's staff (hundreds of people, tens of thousands of records a year — a yearly archive keeps files small). It is not built for millions of simultaneous users; that would need a different database, which this project deliberately does not use.
