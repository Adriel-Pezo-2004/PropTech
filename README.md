# PropTech Analytics

A real estate dashboard for messy data. Import a CRM export or a manual Excel sheet, and it cleans what it can, keeps what it can't, scores each listing's completeness and unlocks charts according to the fields available.

Next.js (App Router), TypeScript, Tailwind CSS, Recharts and MongoDB Atlas.

## Run it

Requires Node.js 22.24 or later (needed by the MongoDB driver) and MongoDB 5.0 or later.

1. `npm install`
2. Put your connection string in `.env.local` (see `.env.example`). In Atlas, allow your IP under Network Access.
3. `npm run dev`, then open http://localhost:3000 and choose **Load Sample Dataset**.

Indexes are created on the first request.

| Command         | What it does                     |
| --------------- | -------------------------------- |
| `npm run dev`   | Development server               |
| `npm run build` | Production build and type check  |
| `npm run lint`  | ESLint                           |

## Deploy to Vercel

Set `MONGODB_URI` and `MONGODB_DB` in the project settings and allow Vercel's IPs in Atlas.

**The app has no login.** Anyone who can open the URL can read and write listings, so turn on Vercel Deployment Protection or add authentication before using real data.

## How data is handled

- **Import:** files are parsed in the browser and sent in chunks of up to 500 rows. A row with an external ID updates the listing with the same ID from the same source. Without one, it is matched by fingerprint across all sources if deduplication is on, and the listing stays with its original source.
- **Sources:** an external ID is unique within its source, enforced by a unique index. Source names ignore case and accents, but use the same name every time: a new name means a new source, and its listings are added again.
- **Updates:** a new import overwrites the fields it has and leaves the rest of the listing as it was.
- **Nothing is dropped:** unmapped columns, and cells that can't be read (such as "Consultar" as a price), are stored in `rawExtra`.
- **Fingerprint:** `district|propertyType|area to 5 m²|price to 5,000 USD`. Rentals round to 50 USD. If any part is missing, a hash of the row is added so that incomplete listings aren't merged with each other.
- **Outliers:** 1.5 × IQR on price/m², per district, property type and operation, for groups of 4 or more.
- **Numbers:** a single separator followed by three digits is read as thousands (`1.250` is 1250).
- **Dates:** day first (`05/03/2025` is 5 March).

To remove the sample data, delete the documents whose `batchId` is `ObjectId("5eed00000000000000000001")` from `properties`, and the document with that `_id` from `import_batches`.
