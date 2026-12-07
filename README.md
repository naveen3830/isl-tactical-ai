# ISL Tactical AI — Football Analytics Dashboard & Vertex AI SQL Copilot

Modular full-stack football intelligence web app built on **115 ISL 2021/22 matches** (`344,647` StatsBomb Open Data events) and deployed to **Google Cloud Run** (`min-instances=0`).

## Architecture

- **Data Pipeline (`notebooks/plot_pitch.ipynb`, `backend/scripts/export_db.py`)**: Computes a `12x8` Markov Expected Threat (`xT`) grid, match-grouped Logistic `xG` model, `PPDA` vs. `Field Tilt`, starter passing networks, and `80%`-core defensive convex hulls into read-only SQLite (`backend/data/isl.db`).
- **Backend (`backend/`)**: FastAPI REST endpoints (`/api/overview`, `/api/players/xt`, `/api/matches`, `/api/matches/{id}/tactics`, `/api/chat`) + Vertex AI Gemini (`gemini-3.8-flash` via `google-genai` `global` endpoint) Text-to-SQL agent with strict `SELECT`/`WITH` guardrails, automatic 1-shot SQL error retry, and `?mode=ro` SQLite isolation.
- **Frontend (`frontend/`)**: React + Vite + TypeScript interactive SVG pitch visualizers + docked Tactical AI Copilot (`View SQL` + inline result tables).

## 1. Run Locally (2 Terminals)

### Backend (`http://127.0.0.1:8000`)
```powershell
cd backend
copy .env.example .env   # set GCP_PROJECT_ID=isl-tactical-ai
gcloud auth application-default login
.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

### Frontend (`http://localhost:5173`)
```powershell
cd frontend
npm run dev
```

*(Run backend tests anytime: `cd backend; .venv\Scripts\pytest.exe -v`)*

## 2. Deploy to GCP Cloud Run (`asia-south1`, `min-instances=0`)

1. **Set Project & Enable APIs** *(after linking billing in GCP Console)*
   ```powershell
   gcloud config set project isl-tactical-ai
   gcloud services enable run.googleapis.com aiplatform.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com iam.googleapis.com
   ```

2. **Create Dedicated Service Account & Grant Vertex AI Role**
   ```powershell
   gcloud iam service-accounts create isl-copilot-sa --display-name="ISL Copilot Cloud Run"
   gcloud projects add-iam-policy-binding isl-tactical-ai --member="serviceAccount:isl-copilot-sa@isl-tactical-ai.iam.gserviceaccount.com" --role="roles/aiplatform.user"
   ```

3. **Deploy Backend Service (`min-instances=0`)**
   ```powershell
   cd d:\Learnings\random\footabal-analytics\backend
   gcloud run deploy isl-tactical-api --source . --region asia-south1 --allow-unauthenticated --min-instances 0 --max-instances 3 --memory 512Mi --service-account=isl-copilot-sa@isl-tactical-ai.iam.gserviceaccount.com --set-env-vars="GCP_PROJECT_ID=isl-tactical-ai,GCP_LOCATION=global,GEMINI_MODEL=gemini-3.8-flash,CORS_ORIGINS=*"
   $API_URL = (gcloud run services describe isl-tactical-api --region asia-south1 --format="value(status.url)")
   ```

4. **Deploy React Frontend Service (`min-instances=0`)**
   ```powershell
   cd d:\Learnings\random\footabal-analytics\frontend
   $API_URL = (gcloud run services describe isl-tactical-api --region asia-south1 --format="value(status.url)")
   gcloud run deploy isl-tactical-web --source . --region asia-south1 --allow-unauthenticated --min-instances 0 --max-instances 3 --set-env-vars="API_BASE_URL=$API_URL"
   $WEB_URL = (gcloud run services describe isl-tactical-web --region asia-south1 --format="value(status.url)")
   ```

5. *(Recommended after deploy)* Lock backend `CORS_ORIGINS` strictly to your frontend Cloud Run URL:
   ```powershell
   $WEB_URL = (gcloud run services describe isl-tactical-web --region asia-south1 --format="value(status.url)")
   gcloud run services update isl-tactical-api --region asia-south1 --update-env-vars="CORS_ORIGINS=$WEB_URL"
   Write-Host "Live App URL: $WEB_URL"
   ```

## 3. GitHub Actions CI/CD Auto-Deploy

Every push/PR automatically runs backend `pytest` + frontend `npm run build` via [.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml). To enable automatic Cloud Run deploys on push to `main`:

1. Create a deployer JSON key (`roles/run.admin`, `roles/cloudbuild.builds.editor`, `roles/iam.serviceAccountUser`, `roles/artifactregistry.writer`, `roles/storage.admin`) and save it in GitHub **Settings -> Secrets -> Actions** as `GCP_SA_KEY`.
2. Add GitHub **Settings -> Variables -> Actions** variable `GCP_DEPLOY_ENABLED` = `true`.
