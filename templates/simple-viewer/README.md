# Simple iModel Viewer

A minimal web application that authenticates with Bentley IMS, lets you browse iTwins and search for iModels or Cesium 3D Tiles reality models, and loads them in CesiumJS.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure `VITE_BENTLEY_CLIENT_ID` (and optionally `VITE_ION_TOKEN` for Cesium World Terrain):
   ```bash
   cp .env.example .env
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — start Vite dev server
- `npm run build` — typecheck and build for production
- `npm run typecheck` — run TypeScript typechecking
- `npm run lint` — run ESLint
- `npm test -- --run` — run unit and contract tests
