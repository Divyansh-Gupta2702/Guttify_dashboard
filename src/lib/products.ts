import { LIFECHART_DEFAULT_PRODUCTS } from "./lifechart-catalog";
import { prisma } from "./prisma";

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

export async function ensureProductCatalogSeeded() {
  const count = await prisma.product.count();
  if (count > 0) return;

  for (const item of LIFECHART_DEFAULT_PRODUCTS) {
    await prisma.product.upsert({
      where: { handle: item.handle },
      update: {
        title: item.title,
        productType: item.productType,
        price: item.price,
      },
      create: {
        id: item.id,
        title: item.title,
        handle: item.handle,
        productType: item.productType,
        price: item.price,
      },
    });
  }
}

export async function syncLifechartCatalog(): Promise<{ synced: number }> {
  let page = 1;
  const fetched: ShopifyProductPayload[] = [];

  while (page <= 10) {
    const res = await fetch(`${LIFECHART_PRODUCTS_ENDPOINT}&page=${page}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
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

  for (const prod of fetched) {
    const firstPrice = Number(prod.variants?.[0]?.price ?? 0);
    await prisma.product.upsert({
      where: { handle: prod.handle },
      update: {
        title: prod.title.trim(),
        productType: prod.product_type?.trim() || null,
        price: Number.isFinite(firstPrice) ? firstPrice : 0,
        imageUrl: prod.images?.[0]?.src ?? null,
      },
      create: {
        id: String(prod.id),
        title: prod.title.trim(),
        handle: prod.handle,
        productType: prod.product_type?.trim() || null,
        price: Number.isFinite(firstPrice) ? firstPrice : 0,
        imageUrl: prod.images?.[0]?.src ?? null,
      },
    });
  }

  return { synced: fetched.length };
}
