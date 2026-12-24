# Pallet OS

Jaztea's pallet CRM, running on Pallet OS. Vercel serverless, TiDB Cloud, passwordless email OTP. npm only.

## Critical rules

- **npm only.** Never pnpm or yarn.
- **Schema first.** Read `database/schema.sql`. Change schema with `database/migrations/`, apply it, then update `schema.sql`.
- **API monolith.** Runtime logic stays inline in `api/index.ts`. No runtime imports from `shared/` or sibling `api` files.
- **Redux only for data.** Components dispatch thunks. They do not call axios or fetch.
- **Swagger and DESIGN_SYSTEM.md** update in the same change as API or visual work.
- **i18n.** Every user-visible string uses `t()`. Add the key to both `client/locales/en/translation.json` and `es`.
- **Tests.** `npm test` covers API integration (including stock and OTP edges) and UI specs. `npm run test:e2e` runs Playwright. `npm run deploy:prod` is the production path (`-- --e2e` adds Playwright, `-- --dry-run` stops before the upload).
- **Mobile.** No document horizontal scroll. Under 900px the shell is a top bar and drawer.

Cursor rules in `.cursor/rules/` are the detailed version of the above.

## Dev

```bash
npm install
npm run db:migrate
npm run dev
```

Vite is on port 8080. The API listens on 8081 and is proxied at `/api`.

## First tenant

Slug `jaztea`. Super admin Alex Gomez, `alex@disruptinglabs.com`. Sign-in is a 6-digit email code.
