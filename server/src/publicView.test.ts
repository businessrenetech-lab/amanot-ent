import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicProducts, publicSettings } from './publicView';

const product = { id: 'p1', name: 'AC', retailPrice: 62000, costPrice: 50000, wholesalePrice: 57000, supplierId: 's', supplierName: 'S', stockQty: 9, minStockAlert: 3, brand: 'Gree' };

test('public products never carry cost, wholesale, supplier or stock', () => {
  const [p] = publicProducts([product], { showPricesOnWebsite: true });
  assert.deepEqual(Object.keys(p).sort(), ['brand', 'id', 'name', 'retailPrice']);
});

test('retail price is hidden when the website hides prices', () => {
  const [p] = publicProducts([product], { showPricesOnWebsite: false });
  assert.equal('retailPrice' in p, false);
});

test('public settings drop the SMS credentials', () => {
  const s = publicSettings({ alphaSmsApiKey: 'secret', alphaSmsSenderId: 'x', alphaSmsApiUrl: 'u', showPricesOnWebsite: true, amanotEnterprisePhone: '1' });
  assert.deepEqual(s, { showPricesOnWebsite: true, amanotEnterprisePhone: '1' });
});
