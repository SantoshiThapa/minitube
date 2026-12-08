# MiniTube (Node.js + MongoDB + 3 workers)

## Run locally
1. Copy `.env.example` to `.env` and paste your MongoDB Atlas connection string.
2. `npm install`
3. Open 4 terminals and run one each:
   - `node server.js`
   - `node workers/processor.js`
   - `node workers/stats.js`
   - `node workers/cleanup.js`
4. Open http://localhost:3000

## Deploy to Render
Push this folder to GitHub (without `.env`), then on Render: New -> Blueprint, pick the repo,
and set `MONGODB_URI` for all four services.
