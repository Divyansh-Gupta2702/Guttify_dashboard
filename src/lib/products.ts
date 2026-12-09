import { LIFECHART_DEFAULT_PRODUCTS } from "./lifechart-catalog";
import { queryOne, withTransaction } from "./db";

const LIFECHART_PRODUCTS_ENDPOINT =
  "https://www.lifechartayurveda.in/products.json?limit=250";

interface ShopifyProductPayload {
  id: number | string;
  title: string;
  handle: string;
  product_type?: string;
  variants?: Array<{ price?: string | number }>;
  images?: Array<{ src?: string }>;
}

let catalogSeeded = false;

export async function ensureProductCatalogSeeded() {
  if (catalogSeeded) return;
  const row = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS "count" FROM "Product"`
  );
  if ((row?.count ?? 0) > 0) {
    catalogSeeded = true;
    return;
  }

  await withTransaction(async (client) => {
    for (const item of LIFECHART_DEFAULT_PRODUCTS) {
      await client.query(
        `INSERT INTO "Product" ("id", "title", "handle", "productType", "price", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         ON CONFLICT ("handle") DO UPDATE
         SET "title" = EXCLUDED."title",
             "productType" = EXCLUDED."productType",
             "price" = EXCLUDED."price",
             "updatedAt" = NOW()`,
        [item.id, item.title, item.handle, item.productType, item.price]
      );
    }
  });
  catalogSeeded = true;
}

export async function syncLifechartCatalog(): Promise<{ synced: number }> {
  let page = 1;
  const fetched: ShopifyProductPayload[] = [];

  while (page <= 10) {
    const res = await fetch(`${LIFECHART_PRODUCTS_ENDPOINT}&page=${page}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`LifeChart website returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as { products?: ShopifyProductPayload[] };
    const batch = json.products ?? [];
    if (batch.length === 0) break;
    fetched.push(...batch);
    if (batch.length < 250) break;
    page += 1;
  }

  const chunkSize = 50;
  for (let i = 0; i < fetched.length; i += chunkSize) {
    const chunk = fetched.slice(i, i + chunkSize);
    await withTransaction(async (client) => {
      for (const prod of chunk) {
        const firstPrice = Number(prod.variants?.[0]?.price ?? 0);
        const price = Number.isFinite(firstPrice) ? firstPrice : 0;
        const imageUrl = prod.images?.[0]?.src ?? null;
        await client.query(
          `INSERT INTO "Product" ("id", "title", "handle", "productType", "price", "imageUrl", "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
           ON CONFLICT ("handle") DO UPDATE
           SET "title" = EXCLUDED."title",
               "productType" = EXCLUDED."productType",
               "price" = EXCLUDED."price",
               "imageUrl" = EXCLUDED."imageUrl",
               "updatedAt" = NOW()`,
          [
            String(prod.id),
            prod.title.trim(),
            prod.handle,
            prod.product_type?.trim() || null,
            price,
            imageUrl,
          ]
        );
      }
    });
  }

  catalogSeeded = true;
  return { synced: fetched.length };
}
