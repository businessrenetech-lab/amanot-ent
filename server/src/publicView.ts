// What the public storefront may see. Everything else (cost and wholesale
// prices, suppliers, stock levels, SMS credentials…) stays behind the login.

const PRODUCT_FIELDS = [
  'id', 'sku', 'name', 'business', 'brand', 'category', 'retailPrice', 'unit', 'warranty',
  'image', 'images', 'tags', 'description', 'storefrontDescription', 'isFeaturedOnWebsite',
  'model', 'typeSeries', 'acType', 'capacity', 'size', 'installationCharge', 'extraPipingFeePerFt',
] as const;

const SETTINGS_FIELDS = [
  'showPricesOnWebsite', 'allowOnlineQuoteRequest', 'currencySymbol',
  'amanotElectronicsPhone', 'amanotElectronicsAddress', 'amanotEnterprisePhone', 'amanotEnterpriseAddress',
  'brandLogos',
] as const;

const pick = (o: any, keys: readonly string[]) => {
  const out: Record<string, unknown> = {};
  if (!o || typeof o !== 'object') return out;
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
};

export function publicSettings(settings: any) {
  return settings ? pick(settings, SETTINGS_FIELDS) : settings;
}

export function publicProducts(products: any[], settings: any) {
  const showPrices = settings?.showPricesOnWebsite !== false;
  return (products || []).map((p) => {
    const out = pick(p, PRODUCT_FIELDS);
    if (!showPrices) delete out.retailPrice;
    return out;
  });
}
