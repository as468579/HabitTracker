# Ubuntu 搬遷

目的網址：`https://habit-tracker.jrstudio-sw.com`。SSH 使用既有別名 `web-app-ubuntu-24`。請在伺服器的 `ACCESS_ALLOWED_EMAIL` 設定允許登入的信箱。

## 環境隔離

正式網站已使用 Cloudflare Access 和 Tunnel。新功能及修正僅部署到 Dev，發布、回復與驗收流程請見 [環境管理](ENVIRONMENTS.md)。下方保留初次搬遷的歷史紀錄。

## 初次部署狀態（2026-12-07）

Ubuntu 服務已切換至 `/home/ubuntu/habittracker/releases/20261207-hermes-v1`，前一版與部署前的 SQLite／設定備份仍保留。HabitTracker 與 Hermes 都維持 loopback 監聽；Hermes 金鑰已在主機內配置到 App 環境檔，未傳回聊天或寫入儲存庫。真實合成消費與缺少金額的追問測試均通過，沒有寫入個人帳本。完整 70 個測試、Lint、型別檢查及 Web 建置通過。

Access team domain／AUD 尚未建立或填入，服務 health 顯示 `authenticationConfigured: false`，未登入 API 仍回 401。從 Ubuntu 檢測目的 hostname 尚無法 DNS 解析；需要先完成 Cloudflare Zero Trust 組織、Access application 與網域／Tunnel 路由，再驗證手機登入及正式記帳。原 Sites 部署未因本次 Ubuntu 更新而變更。

## 架構

- Ubuntu 執行獨立 HabitTracker Node 服務，綁定 `127.0.0.1:3187`，重用現有資料驗證與 revision 衝突檢查。
- Cloudflare Access 保護網域；後端驗證 JWT 簽章、issuer、AUD、有效時間及精確信箱。未填 Access 設定時拒絕資料存取。
- 原始 Sites 身分不再由客戶端標頭傳入，驗證成功後映射至備份中的原 user_id，延續原資料。
- 資料使用主機上的 SQLite，WAL 模式、檔案權限 600；手機／電腦都連同一個後端。
- Hermes API 留在本機 `127.0.0.1:8642`。`HERMES_API_URL` 與 `HERMES_API_KEY` 只放在 Ubuntu 的 App 設定檔。
- Hermes 的 `platform_toolsets.api_server` 設為 `[]`，只限制 HTTP API 平台；CLI 平台設定保留。每次記帳前再次檢查 API 工具清單，非空或格式無法辨識就拒絕呼叫模型。
- 記帳 API 先驗證 Access JWT、同來源 Origin、JSON 與訊息大小，並要求訊息已保存在該帳號帳本。歷史由後端讀取，不信任瀏覽器附帶的歷史。
- 使用帳號與訊息 ID 衍生的 Hermes session/idempotency key；回傳必須完成且為有效 JSON 記帳計畫。品項、整數分金額、TWD、日期與分類全部驗證通過後，前端才依 revision 儲存，來源標記為 Hermes。錯誤或追問不新增消費。

## 部署檔案

`deploy/ubuntu/app.env.example` 為非機密設定樣板。實際檔案在主機 `~/habittracker/config/app.env`，不進 Git。`ACCESS_TEAM_DOMAIN` 和 `ACCESS_AUDIENCE` 必須來自實際建立的 Access application。

`deploy/ubuntu/habittracker.service` 供系統 systemd 執行，使用 ubuntu 帳號、限制記憶體，資料目錄獨立於版本檔案。Nginx 範例目前只監聽 loopback，正式路由與 HTTPS 在 Access 設定完成後配置。

本機以 Node 24 執行 Web 建置，再執行 `node scripts/package-ubuntu.cjs`。套件只有編譯資產、後端與部署範本，不含 `.env`、私鑰、個人資料備份或本機預覽 SQLite。

## 資料搬遷

正式 D1 匯出另存 `artifacts/ubuntu-migration/`，已由 Git 忽略。`scripts/import-ubuntu.cjs` 驗證完整 tasks／expenses 文件、單一 user_id 及 revision，只允許匯入空資料庫。不要用本機預覽資料代替正式資料。

切換前再次匯出比對 revision，避免把準備期間新增的任務漏掉。首次匯出只是備份與搬遷演練。驗證新網域登入、資料、PWA 與 Hermes 前，保留原 Sites 網站與 D1。

## 驗證

新增 `tests/ubuntu.test.cjs`：有效簽章、不同使用者／issuer／AUD、過期、偽造、金鑰輪換、原始身分標頭偽造、Host 與 Origin 驗證。需要允許測試連到本機 HTTP port。伺服器套件可以在沒有 Access 設定時啟動，但除了 health 外會拒絕存取。

Hermes adapter 測試位於 `tests/hermes.test.cjs`；HTTP 測試也驗證 Access、CSRF、已保存訊息及重複送出鎖定。真實 Hermes 合成文字測試不會寫入使用者帳本。

## Cloudflare Access 建立步驟

在 Cloudflare Dashboard → Zero Trust → Access controls → Applications 建立 application，選 Self-hosted and private，加入 public hostname `habit-tracker.jrstudio-sw.com` 並保護全部路徑。Allow policy 的 Include 使用 Emails，只允許擁有者信箱；登入方式可選 One-time PIN。不要設定 Everyone 或 Bypass policy。

完成後將 `https://<team>.cloudflareaccess.com` 填入 App 環境變數 `ACCESS_TEAM_DOMAIN`，該 application 的 Audience tag 填入 `ACCESS_AUDIENCE`，再重啟 HabitTracker。這兩項不是金鑰；Hermes 金鑰仍只留在 Ubuntu。Access 尚未設定時，後端保持拒絕資料與記帳操作。

官方文件：https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
