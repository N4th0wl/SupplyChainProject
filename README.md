# SmartPoultry Multi-Chain — Panduan Deployment Lokal & Port Forwarding

Ekosistem **SmartPoultry Multi-Chain** terdiri dari 4 aplikasi full-stack (Frontend + Backend), 1 instance MySQL dengan 4 database terintegrasi (*cross-chain*), dan 1 node Blockchain EVM (Hardhat / Solidity).

---

## 1. Daftar Service & Port

| Node / Service | Backend Port | Frontend Port | Database MySQL | Direktori |
|---|---|---|---|---|
| **1. Farmers (Peternakan)** | `5000` | `5173` | `smartpoultry_peternakan` | `SmartPoultryBlockchain_Farmers/` |
| **2. Processor** | `5001` | `5175` | `smartpoultry_processor` | `SmartPoultryMultiChain_Processor/` |
| **3. Kurir (Multi-Leg)** | `5002` | `5174` | `smartpoultry_kurir` | `SmartPoultryMultichain_Kurir/` |
| **4. Retailer** | `5003` | `5176` | `smartpoultry_retailer` | `SmartPoultryMultichain_Retailer/` |
| **MySQL 8.4** | `3306` | — | 4 schema di atas | `DBSmartPoultry/` |
| **EVM Node (Hardhat)** | `8545` | — | On-chain (`SmartPoultrySupplyChain.sol`) | `blockchain/` |

---

## 2. Prasyarat Lokal

- **Node.js** v18+ (disarankan v20 LTS) & **npm**
- **MySQL 8.x** (lokal XAMPP/Laragon/MySQL Server, atau **Docker Desktop** via `docker-compose.yml`)
- **Git** (opsional)

> **Penting untuk MySQL di Windows/Linux:** Pastikan MySQL dijalankan dengan `lower_case_table_names=1` agar query lintas database (*cross-chain*) konsisten. Jika memakai `docker-compose.yml`, konfigurasi ini sudah otomatis aktif.

---

## 3. Persiapan Database & Blockchain (Sekali Setup)

### Opsi A — Menggunakan Docker Compose (Paling Praktis)
Menjalankan MySQL 8.4 (otomatis mengimpor keempat file `.sql` di `DBSmartPoultry/`) dan EVM Node Hardhat di port `8545`:

```bash
docker compose up -d
```

Setelah container `smartpoultry-evm-node` berjalan, deploy smart contract ke node lokal:

```bash
cd blockchain
npm install
npm run deploy:local
```

### Opsi B — Tanpa Docker (MySQL Lokal + Hardhat Manual)
1. **Import 4 Database MySQL** (urutkan satu per satu di MySQL CLI / phpMyAdmin / DBeaver):
   - `DBSmartPoultry/smartpoultry_peternakan.sql`
   - `DBSmartPoultry/smartpoultry_kurir.sql`
   - `DBSmartPoultry/smartpoultry_processor.sql`
   - `DBSmartPoultry/smartpoultry_retailer.sql`

2. **Install, Compile & Jalankan Node Blockchain Lokal**:
   ```bash
   # Terminal 1 — Jalankan Hardhat Local Node (http://127.0.0.1:8545)
   cd blockchain
   npm install
   npm run compile
   npm run node
   ```
   ```bash
   # Terminal 2 — Deploy Smart Contract
   cd blockchain
   npm run deploy:local
   ```
   > Hasil deploy otomatis tersimpan di `blockchain/deployments/contract-config.json` dan dibaca oleh keempat backend.

---

## 4. Konfigurasi `.env` & Menjalankan Semua Aplikasi di Lokal

### A. Konfigurasi Environment Variable (`.env`)
Pastikan setiap folder `backend/.env` memiliki koneksi MySQL dan konfigurasi EVM lokal:

```env
# Contoh backend/.env (sesuaikan DB_NAME dan PORT per node)
PORT=5000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=smartpoultry_peternakan
JWT_SECRET=smartpoultry_dev_secret_key

# Cross-chain DB (jika diperlukan oleh node terkait)
PETERNAKAN_DB_NAME=smartpoultry_peternakan
KURIR_DB_NAME=smartpoultry_kurir
PROCESSOR_DB_NAME=smartpoultry_processor
RETAILER_DB_NAME=smartpoultry_retailer

# Blockchain EVM Lokal
BLOCKCHAIN_RPC_URL=http://127.0.0.1:8545
```

Untuk masing-masing **`frontend/.env`**:
- **Mode Lokal Biasa** (akses dari `localhost`):
  - Farmers: `VITE_API_URL=http://localhost:5000/api`
  - Processor: `VITE_API_URL=http://localhost:5001/api`
  - Kurir: `VITE_API_URL=http://localhost:5002/api`
  - Retailer: `VITE_API_URL=http://localhost:5003/api`
- **Mode Port Forwarding / Tunnel** (direkomendasikan — lihat Bagian 5):
  - Set di keempat `frontend/.env`:
    ```env
    VITE_API_URL=/api
    ```

### B. Install Dependencies & Jalankan Keempat Backend + Frontend
Jika `node_modules` belum terpasang di salah satu folder, jalankan `npm install` terlebih dahulu di masing-masing folder `backend` dan `frontend`.

Jalankan di terminal terpisah (atau gunakan split terminal):

**1. Farmers (Backend `5000` & Frontend `5173`)**
```bash
cd SmartPoultryBlockchain_Farmers/backend && npm run dev
cd SmartPoultryBlockchain_Farmers/frontend && npm run dev
```

**2. Kurir (Backend `5002` & Frontend `5174`)**
```bash
cd SmartPoultryMultichain_Kurir/backend && npm run dev
cd SmartPoultryMultichain_Kurir/frontend && npm run dev
```

**3. Processor (Backend `5001` & Frontend `5175`)**
```bash
cd SmartPoultryMultiChain_Processor/backend && npm run dev
cd SmartPoultryMultiChain_Processor/frontend && npm run dev
```

**4. Retailer (Backend `5003` & Frontend `5176`)**
```bash
cd SmartPoultryMultichain_Retailer/backend && npm run dev
cd SmartPoultryMultichain_Retailer/frontend && npm run dev
```

Akses di browser lokal:
- Farmers: `http://localhost:5173`
- Kurir: `http://localhost:5174`
- Processor: `http://localhost:5175`
- Retailer: `http://localhost:5176`

---

## 5. Cara Port Forwarding (Bisa Diakses dari Perangkat Lain / Internet)

**Ya, sangat bisa.** Keempat `vite.config.js` di project ini sudah dikonfigurasi dengan:
- `server.host: '0.0.0.0'` (menerima koneksi dari luar `localhost`),
- `proxy: { '/api': ... }` (meneruskan request `/api` dari frontend langsung ke backend lokal masing-masing), dan
- `allowedHosts` yang sudah mendukung `.devtunnels.ms`.

### Cara 1 — VS Code Port Forwarding (Paling Mudah, Gratis, HTTPS)
1. Buka folder project di **VS Code**, lalu jalankan keempat frontend dan backend seperti langkah di atas.
2. Buka tab **PORTS** di panel bawah VS Code (`Ctrl + ~` → tab **Ports**).
3. Klik **Forward a Port** dan tambahkan port frontend:
   - `5173` (Farmers)
   - `5174` (Kurir)
   - `5175` (Processor)
   - `5176` (Retailer)
4. Pastikan pada setiap `frontend/.env`, nilai `VITE_API_URL` diisi:
   ```env
   VITE_API_URL=/api
   ```
   *(Dengan `/api`, browser pengakses tidak perlu mengakses `localhost:5000` di perangkat mereka; request otomatis di-proxy oleh Vite ke backend di laptop/PC Anda. Anda tidak wajib mem-forward port backend `5000–5003` ke publik.)*
5. Klik kanan port di tab **Ports** → **Port Visibility** → ubah ke **Public** jika ingin dibuka dari HP/perangkat lain tanpa login GitHub/Microsoft.
6. Bagikan **Forwarded Address** (`https://...-5173.asse.devtunnels.ms`, dst.).

> **Jika memakai domain tunnel sendiri (bukan `devtunnels.ms`)**, misalnya **ngrok** atau **Cloudflare Tunnel (`cloudflared`)**, tambahkan domain tersebut ke `allowedHosts` di `vite.config.js` atau set `allowedHosts: true` pada `server` Vite.

### Cara 2 — Cloudflare Tunnel (`cloudflared`) / ngrok
Contoh cepat menggunakan `cloudflared` (cukup forward 4 port frontend jika `VITE_API_URL=/api`):

```bash
cloudflared tunnel --url http://localhost:5173
cloudflared tunnel --url http://localhost:5174
cloudflared tunnel --url http://localhost:5175
cloudflared tunnel --url http://localhost:5176
```

### Cara 3 — Port Forwarding Router (Jaringan LAN / IP Publik ISP)
1. Pastikan port `5173–5176` diizinkan di **Windows Defender Firewall** (Inbound Rule TCP `5173-5176`).
2. Di pengaturan router (NAT / Virtual Server / Port Forwarding), arahkan port eksternal `5173–5176` ke **IP LAN** komputer host Anda (misal `192.168.1.10`).
3. Untuk akses dalam satu Wi-Fi/LAN, cukup buka `http://<IP-LAN-ANDA>:5173` (dengan `VITE_API_URL=/api`).
4. Catatan: Untuk akses IP Publik via router, pastikan ISP tidak menggunakan CGNAT dan gunakan `VITE_API_URL=/api` agar tidak terblokir Mixed Content / CORS.

---

## 6. Troubleshooting Singkat
- **Halaman blank atau "Invalid Host Header" saat port forwarding**: Pastikan domain tunnel terdaftar di `allowedHosts` pada `vite.config.js` masing-masing frontend.
- **Request API gagal (`Network Error` / CORS) saat diakses dari HP/perangkat lain**: Pastikan `VITE_API_URL=/api` di `frontend/.env` lalu **restart** `npm run dev` pada frontend agar Vite memuat ulang env dan mengaktifkan proxy `/api`.
- **Blockchain status `OFFCHAIN_FALLBACK`**: Pastikan node Hardhat (`8545`) berjalan dan `npm run deploy:local` sudah dijalankan di folder `blockchain/`. Aplikasi bisnis tetap berjalan normal secara off-chain meskipun node EVM mati.
