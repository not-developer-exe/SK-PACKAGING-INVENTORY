# Oracle Cloud Always Free — ERP-only deployment

This stack deliberately excludes BOX-RATE-CALCULATOR and /box-costing/.

## Always Free limits

Use VM.Standard.A1.Flex within the current Always Free allowance: at most 2 OCPUs and 12 GB RAM total across A1 instances, and keep combined boot/block volumes within 200 GB. Create the VM in your tenancy's home region and verify the console labels the selected shape and storage Always Free eligible. Capacity is not guaranteed. Oracle can reclaim qualifying idle compute instances.

Official limits: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
Oracle says card verification may be requested during signup but it is not charged unless you upgrade: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm

## 1. Create the VM

- Sign up for Oracle Cloud Free Tier if you do not already have an account.
- Choose the home region carefully; it cannot be changed later. Mumbai or Hyderabad are suitable India choices if offered.
- Create Ubuntu 24.04 ARM, shape VM.Standard.A1.Flex, 2 OCPUs and 12 GB RAM maximum.
- Use only an Always Free eligible boot volume and stay within the 200 GB total block-volume allowance.
- Assign a public IPv4 address.
- Allow TCP 22 only from your current IP; allow TCP 80 and 443 for public web traffic.
- Save the SSH private key securely. Never put it in GitHub or chat.
- If A1 capacity is unavailable, wait or try another availability domain in the same home region. Do not choose a paid shape.

## 2. Atlas access

- Add the VM public IP as a /32 entry in the Atlas project's network access list.
- Create a dedicated database user with only readWrite on database test, scoped to Cluster0.
- Do not reuse atlasAdmin or the broad sk_packaging user.
- Copy the SRV connection string for database test. URL-encode special characters in the password.
- After verifying the VM connection, remove the broad 0.0.0.0/0 Atlas access entry; retain only required trusted IPs.

## 3. Install and start ERP

SSH into the VM and run:

```bash
sudo apt-get update
sudo apt-get install -y git
git clone --branch deploy/oracle-always-free https://github.com/not-developer-exe/SK-PACKAGING-INVENTORY.git
cd SK-PACKAGING-INVENTORY
sudo bash deploy/oracle/setup.sh
```

The script installs Docker, prompts for the Atlas URI without echoing it, asks for an ERP hostname, generates a JWT secret locally, writes both env files with mode 600, and starts the ERP API, frontend and Caddy. Caddy obtains and renews HTTPS certificates automatically once DNS points to the VM and ports 80/443 are reachable. It does not set an owner password or run a seed script.

## 4. HTTPS

Point your domain A record to the VM public IP before running setup. If you do not own a domain, you can register a free DuckDNS hostname and point it to the VM IP. Caddy automatically obtains and renews HTTPS certificates. Do not expose API port 5001 publicly.

## 5. Verify

```bash
docker compose -f docker-compose.oracle.yml ps
curl -fsS http://127.0.0.1/api/health
docker compose -f docker-compose.oracle.yml logs --tail=100 server
```

## Production gates

- Latest main CI run has one failing backend integration test (102/103 pass): a finished-goods dispatch test expects 201 before quality inspection has passed; API returns 409. Fix and rerun CI before treating ERP as production-ready.
- Server/src/config/db.js currently changes roles for every non-owner user whose role is not accountant on API startup. Confirm or narrow this before first production API startup.
- Take an Atlas backup before first production startup; do not import, clear, or migrate stock during deployment.
