export interface CatalogProductSeed {
  id: string;
  code: string;
  name: string;
  title: string;
  handle: string;
  productType: string | null;
  price: number;
}

const RAW_COMPANY_PRODUCTS: Array<{ code: string; name: string }> = [
  { code: "SC", name: "Stomach Care Granules" },
  { code: "GG", name: "Gas Gul" },
  { code: "LC", name: "Liver Care Capsules" },
  { code: "P(N)", name: "Piles Care Capsules" },
  { code: "LA", name: "Liv Amrit Syrup" },
  { code: "DD", name: "Digestion Care Syrup" },
  { code: "AC", name: "Acidity Care Syrup" },
  { code: "HT", name: "Herbal Tea" },
  { code: "DDrop", name: "Detox Drops" },
  { code: "ADrop", name: "Acidity drops" },
  { code: "PDrop", name: "Piles care Drops" },
  { code: "CDrop", name: "Constipation Drops" },
  { code: "UDrop", name: "Ulcer care Drops" },
  { code: "LDrop", name: "Liver care drops" },
  { code: "PSpray", name: "Piles Oil Spray" },
  { code: "LL", name: "Liver Lift - Orange" },
  { code: "LLS", name: "Liver Lift - Strawberry" },
  { code: "DB", name: "Digest Boost" },
  { code: "AA", name: "Apple Active" },
  { code: "PPO", name: "Piles Pure - Orange" },
  { code: "PPC", name: "Piles Pure - Cola Blast" },
  { code: "AE", name: "Acid Ease" },
  { code: "GLB", name: "GloLux – GlutaGlow Skin Effervescent Tablets (Blueberry)" },
  { code: "GLC", name: "GloLux – GlutaGlow Skin Effervescent Tablets (Cola Blast)" },
  { code: "PSpray(N)", name: "Piloease Cooling Comfort Spray" },
  { code: "Poo", name: "Guttify Poopie" },
  { code: "DBS", name: "Digest Boost Syp" },
  { code: "DC", name: "Digestive Cap" },
  { code: "AES", name: "Acid Ease Syp" },
  { code: "CM", name: "Chocolate Mix Berry" },
  { code: "CO", name: "Chocolate Orange" },
  { code: "CP", name: "Chocolate Peanut Butter" },
];

export const LIFECHART_DEFAULT_PRODUCTS: CatalogProductSeed[] =
  RAW_COMPANY_PRODUCTS.map(({ code, name }) => ({
    id: `prod-${code.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    code,
    name,
    title: `${code} - ${name}`,
    handle: code,
    productType: code,
    price: 0,
  }));

const CODE_BY_LOWER_KEY = new Map<string, string>();
for (const item of LIFECHART_DEFAULT_PRODUCTS) {
  CODE_BY_LOWER_KEY.set(item.code.toLowerCase(), item.code);
  CODE_BY_LOWER_KEY.set(item.name.toLowerCase(), item.code);
  CODE_BY_LOWER_KEY.set(item.title.toLowerCase(), item.code);
}

const PRODUCT_NAME_ALIASES: Record<string, string> = {
  "stomach care": "SC",
  "liver care": "LC",
  "piles care": "P(N)",
  "liv amrit": "LA",
  "digestive care": "DD",
  "acidity care": "AC",
  "detox drop": "DDrop",
  "acidity relief drop": "ADrop",
  "piles care drop": "PDrop",
  "constipation drop": "CDrop",
  "ulcer care drop": "UDrop",
  "liver care drop": "LDrop",
  "piles spray": "PSpray",
  "liver lift(orange)": "LL",
  "liver lift(strawberry)": "LLS",
  "digestive boost": "DB",
  "piles pure (orange)": "PPO",
  "piles pure (cola)": "PPC",
  "glolux (blueberry)": "GLB",
  "glolux (cola)": "GLC",
  "piloese": "PSpray(N)",
  "poopie": "Poo",
  "mix berry": "CM",
  "peanut butter": "CP",
};

for (const [alias, code] of Object.entries(PRODUCT_NAME_ALIASES)) {
  CODE_BY_LOWER_KEY.set(alias, code);
}

export function resolveProductCode(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return "";

  const normalized = trimmed.replace(/^guttify:\s*/i, "").toLowerCase();
  const direct = CODE_BY_LOWER_KEY.get(normalized);
  if (direct) return direct;

  const prefixMatch = trimmed.match(/^([^\s\-—(]+(?:\([^)]*\))?)\s*(?:-|—|\()/);
  if (prefixMatch) {
    const candidate = CODE_BY_LOWER_KEY.get(prefixMatch[1].trim().toLowerCase());
    if (candidate) return candidate;
  }

  return trimmed;
}
