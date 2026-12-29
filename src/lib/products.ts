import { LIFECHART_DEFAULT_PRODUCTS } from "./lifechart-catalog";
import { withTransaction } from "./db";

let catalogSeeded = false;

async function replaceCatalogWithDefaultProducts(): Promise<number> {
  const handles = LIFECHART_DEFAULT_PRODUCTS.map((item) => item.handle);

  await withTransaction(async (client) => {
    await client.query(
      `DELETE FROM "Product" WHERE NOT ("handle" = ANY($1::text[]))`,
      [handles]
    );

    for (const item of LIFECHART_DEFAULT_PRODUCTS) {
      await client.query(
        `INSERT INTO "Product" ("id", "title", "handle", "productType", "price", "imageUrl", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, NULL, NOW(), NOW())
         ON CONFLICT ("handle") DO UPDATE
         SET "title" = EXCLUDED."title",
             "productType" = EXCLUDED."productType",
             "price" = EXCLUDED."price",
             "imageUrl" = NULL,
             "updatedAt" = NOW()`,
        [item.id, item.title, item.handle, item.productType, item.price]
      );
    }
  });

  catalogSeeded = true;
  return LIFECHART_DEFAULT_PRODUCTS.length;
}

export async function ensureProductCatalogSeeded() {
  if (catalogSeeded) return;
  await replaceCatalogWithDefaultProducts();
}

export async function syncProductCatalog(): Promise<{
  synced: number;
  errors: string[];
}> {
  const synced = await replaceCatalogWithDefaultProducts();
  return { synced, errors: [] };
}
