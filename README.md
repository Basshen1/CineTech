# CineTech

CineTech is an ITEC 4020 movie review app. Guests can search the catalog, read reviews, and ask what published reviews say. Members can submit one rating and review per movie, then edit or delete it. Admins add verified titles and handle flagged reviews, account restrictions, and password reset approvals.

## Run on Windows

1. Extract the ZIP. In VS Code, choose **File → Open Folder** and open the extracted `CineTech` folder containing `package.json`. Open **Terminal → New Terminal**.
2. In PowerShell, run:

   ```powershell
   npm.cmd ci
   Copy-Item .env.example .env
   ```

3. Open `.env` in VS Code. Paste your full key after `OPENAI_API_KEY=`. Keep `OPENAI_MODEL=gpt-6-luna` and leave `PUBLIC_ORIGIN=` empty locally. Save. Keep `.env` private.
4. Run `npm.cmd start` and open [http://127.0.0.1:3000](http://127.0.0.1:3000). SQLite and the six-film catalog are initialized on first start. You can leave the key blank to explore and queue reviews for manual moderation.
5. To create an administrator, open a second PowerShell terminal in the same folder. Enter a private password of at least 12 characters when prompted.

   ```powershell
   $adminSecret = Read-Host "CineTech admin password" -AsSecureString
   $env:CINETECH_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $adminSecret).Password
   npm.cmd run admin -- cinetech_admin
   Remove-Item Env:CINETECH_ADMIN_PASSWORD
   Remove-Variable adminSecret
   ```

   Sign in as `cinetech_admin` to see **Admin**. Use a separate member account for the signup and password-recovery demo. Admin accounts created by the script use a CLI-provisioned password and have no self-service recovery code.

### Verify the AI

Open *Titanic*, choose **Ask the reviews**, and ask “What do reviews say about romance and dinosaurs?” You should see checked-review coverage, some romance evidence, and zero dinosaur mentions. Exact findings depend on the model finding and returning the supporting excerpts. Sign in as a member and submit a new genuine opinion on a movie, then try a gibberish submission on another. Check the Admin page for the latter.

If the questions panel says AI is offline, check the key in `.env` and restart the app. If the model returns an error, check the server terminal for the provider's status and error code, and confirm credit balance and model access in the same OpenAI organization. The backend calls [OpenAI’s Responses API](https://developers.openai.com/api/docs/guides/structured-outputs) directly. The browser talks only to CineTech.

The source and review text are sent to OpenAI when needed for classification or Q&A. The app uses `store: false`. Tell demo participants to keep personal information out of their submissions.

## Deploy on AWS EC2

This deployment uses one Ubuntu x86-64 instance and its attached EBS volume for SQLite. A public hostname you control is needed for the HTTPS recipe below. A managed database and a load balancer are optional and can be skipped for this app.

1. Set a [billing alert or AWS Budget](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-create.html). In Ohio, launch a [Free Plan-eligible EC2 instance](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/EC2_GetStarted.html), such as `t3.micro` if shown eligible, with Ubuntu 24.04, a public IPv4 address, and an 8 GB gp3 root volume. Create and download a key pair. Allow SSH (TCP 22) from **My IP**, and HTTP/HTTPS (TCP 80/443) from the internet. Keep port 3000 internal. Point your hostname’s DNS A record at the EC2 public IP.
2. From PowerShell in the folder with the ZIP, replace both placeholder values with yours.

   ```powershell
   scp -i "C:\path\to\your-key.pem" .\CineTech.zip ubuntu@YOUR_EC2_PUBLIC_IP:~/
   ssh -i "C:\path\to\your-key.pem" ubuntu@YOUR_EC2_PUBLIC_IP
   ```

3. On the EC2 terminal, install Ubuntu packages, download the Node.js 24 x64 release from nodejs.org, verify the checksum, and start setup from the extracted project folder. Commands here assume the default Ubuntu user is `ubuntu`.

   ```bash
   sudo apt update
   sudo apt install -y unzip curl caddy
   cd /tmp
   NODE_RELEASE=v24.22.3
   NODE_ARCHIVE=node-$NODE_RELEASE-linux-x64.tar.xz
   curl -fsSLO "https://nodejs.org/dist/$NODE_RELEASE/$NODE_ARCHIVE"
   curl -fsSLO "https://nodejs.org/dist/$NODE_RELEASE/SHASUMS256.txt"
   awk -v file="$NODE_ARCHIVE" '$2 == file' SHASUMS256.txt | sha256sum -c -
   # Continue after the checksum prints OK.
   sudo tar -xJf "$NODE_ARCHIVE" -C /usr/local --strip-components=1
   cd ~
   unzip CineTech.zip
   cd CineTech
   npm ci --omit=dev
   cp -n .env.example .env
   chmod 600 .env
   nano .env
   ```

   Fill in `OPENAI_API_KEY` with your deployment key. Set `PUBLIC_ORIGIN=https://YOUR_HOSTNAME` without a trailing slash. Keep `HOST=127.0.0.1` and `PORT=3000`. Save with **Ctrl+O**, **Enter**, **Ctrl+X**. Provision the cloud administrator on this server.

   ```bash
   read -rsp 'CineTech admin password: ' CINETECH_ADMIN_PASSWORD
   echo
   export CINETECH_ADMIN_PASSWORD
   npm run admin -- cinetech_admin
   unset CINETECH_ADMIN_PASSWORD
   ```

4. Install the systemd service so CineTech restarts after a reboot. Paste this complete block.

   ```bash
   sudo tee /etc/systemd/system/cinetech.service >/dev/null <<'UNIT'
   [Unit]
   Description=CineTech
   After=network-online.target
   Wants=network-online.target

   [Service]
   User=ubuntu
   WorkingDirectory=/home/ubuntu/CineTech
   ExecStart=/usr/local/bin/node --env-file=.env src/server.js
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   UNIT
   sudo systemctl daemon-reload
   sudo systemctl enable --now cinetech
   sudo systemctl status cinetech --no-pager
   ```

5. Replace the contents of `/etc/caddy/Caddyfile` using `sudo nano /etc/caddy/Caddyfile`. Replace `YOUR_HOSTNAME` with your actual public DNS name. [Caddy HTTPS setup](https://caddyserver.com/docs/automatic-https)

   ```caddyfile
   YOUR_HOSTNAME {
       reverse_proxy 127.0.0.1:3000
   }
   ```

   ```bash
   sudo caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl enable --now caddy
   sudo systemctl reload caddy
   ```

   Open `https://YOUR_HOSTNAME` in a browser and repeat the AI check and member sign-in. To inspect logs, use `sudo journalctl -u cinetech -n 60 --no-pager` or `sudo journalctl -u caddy -n 60 --no-pager`. A changed public IP needs a matching DNS update. Record a backup demo before taking the instance offline. Back up SQLite before deleting the AWS resources.

## Evaluation and presentation

Run these with your configured key. They make paid API calls and write per-case JSON, metrics JSON, and an HTML report with a chart under `data/evaluation/`.

```powershell
npm.cmd run evaluate -- moderation
npm.cmd run evaluate -- qa
```

The built-in 50 moderation cases and 30 Q&A questions are development fixtures. The 600 public demo reviews are **synthetic**, generated from film-specific observations with repeated wording patterns. Their star scores are illustrative. No third-party review text is bundled. No live results are supplied.

For the course evaluation, collect and label submissions you have permission to use. Pass a custom cases file as the next argument. Moderation cases take `movie`, `review`, and `expected` (`publish` or `flag`). Q&A cases take `movie`, `year`, `question`, and `expected` (an array of review counts in question-topic order). Add and publish the corresponding genuine reviews in CineTech before running custom Q&A. The Q&A runner excludes demo reviews for custom cases and evaluates exact count matches. Check each returned topic, quote, and meaning by hand to report answer accuracy and unsupported claims. Include failures and an example of where the model got something wrong. Moderation reports precision, recall, F1 and the four confusion matrix cells. The cost estimate uses standard GPT-6 Luna token prices and completed requests.

The demo sequence is catalog search → Titanic review Q&A → member review submission → admin queue and publish → evaluation report. The assignment also calls for source with team contributions, an AWS URL or recorded demo as applicable, a short report, dataset samples, labeled cases, screenshots, and slides.

## Code map

- `public/` handles browser interactions using HTML, CSS, and fetch.
- `src/server.js` wires Express REST routes and validates requests.
- `src/db.js` holds the SQLite connection, schema, and database helpers.
- `src/auth.js` handles hashed passwords, sessions and rate limiting.
- `src/ai.js` calls OpenAI, confirms quotes against published review text, and counts distinct review IDs. The newest eligible reviews are capped at 200 and 42,000 text characters per question. The app shows how many were checked. A quote match verifies the text exists. Its relevance still depends on the AI classifier.
- `src/seed.js` initializes 100 synthetic reviews per film on first start.
