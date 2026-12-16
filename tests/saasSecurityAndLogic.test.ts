import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  sealEncryptedEnvelope,
  openEncryptedEnvelope,
  timingSafeStringEqual,
  sha256Hex,
} from '../lib/cryptoVaultServer';
import {
  issueAntiBotChallenge,
  verifyAntiBotChallenge,
  inspectEdgeRequestSecurity,
} from '../lib/securityShieldServer';
import {
  validateExternalDomainFormat,
  assertSafeWebhookTargetUrl,
  signWebhookPayload,
  calculateCourierShippingQuote,
  verifyBillingWebhookSignature,
  handleBillingWebhookConciliation,
} from '../lib/saasPlatformExtensionsServer';
import {
  getRolePermissions,
  checkStorePlanQuota,
  evaluateStoreSubscriptionExpiry,
  getEffectiveStoreProductPrice,
  calculatePromoCouponDiscount,
  makeTeamMembershipDocId,
} from '../src/utils/enterpriseSaasHelpers';

test('AES-256-GCM vault seals, verifies AAD context, and rejects tampered ciphertext', () => {
  const secret = 'test_master_secret_key_for_unit_tests_32chars';
  const token = sealEncryptedEnvelope(
    { storeId: 'store_1', role: 'owner' },
    'smtp:vault:test',
    secret
  );
  assert.ok(token.startsWith('v1.'));

  const opened = openEncryptedEnvelope<{ storeId: string; role: string }>(
    token,
    'smtp:vault:test',
    secret
  );
  assert.deepEqual(opened, { storeId: 'store_1', role: 'owner' });

  // Wrong AAD context must fail authentication
  assert.equal(openEncryptedEnvelope(token, 'smtp:vault:wrong', secret), null);

  // Tampered ciphertext must fail GCM tag verification
  const parts = token.split('.');
  parts[3] = `${parts[3].slice(0, -2)}AA`;
  assert.equal(openEncryptedEnvelope(parts.join('.'), 'smtp:vault:test', secret), null);

  assert.equal(timingSafeStringEqual('abc123', 'abc123'), true);
  assert.equal(timingSafeStringEqual('abc123', 'abc124'), false);
  assert.equal(sha256Hex('hello').length, 64);
});

test('Anti-bot challenge roundtrip works once and blocks replay or wrong answers', () => {
  const challenge = issueAntiBotChallenge();
  assert.ok(challenge.token.startsWith('v1.'));
  const [aStr, bStr] = challenge.question.split('+').map((s) => s.trim());
  const sum = Number(aStr) + Number(bStr);

  // Wrong answer rejected without consuming token
  const bad = verifyAntiBotChallenge(challenge.token, sum + 1);
  assert.equal(bad.valid, false);

  // Correct answer succeeds once
  const good = verifyAntiBotChallenge(challenge.token, sum);
  assert.equal(good.valid, true);

  // Replay attempt is blocked
  const replay = verifyAntiBotChallenge(challenge.token, sum);
  assert.equal(replay.valid, false);
});

test('Edge WAF blocks .env probes, SQLi payloads, and scripting API mutations while allowing good crawlers', () => {
  const probe = inspectEdgeRequestSecurity({
    path: '/.env.production',
    rawUrl: '/.env.production',
    method: 'GET',
    ip: '198.51.100.10',
    userAgent: 'Mozilla/5.0',
  });
  assert.equal(probe.allowed, false);
  assert.equal(probe.status, 403);

  const sqli = inspectEdgeRequestSecurity({
    path: '/api/stores/resolve',
    rawUrl: '/api/stores/resolve?host=demo%20union%20select%20password%20from%20users',
    method: 'GET',
    ip: '198.51.100.11',
    userAgent: 'Mozilla/5.0',
  });
  assert.equal(sqli.allowed, false);

  const botMutation = inspectEdgeRequestSecurity({
    path: '/api/stores/courier-quote',
    rawUrl: '/api/stores/courier-quote',
    method: 'POST',
    ip: '198.51.100.12',
    userAgent: 'python-requests/2.31.0',
  });
  assert.equal(botMutation.allowed, false);

  const crawler = inspectEdgeRequestSecurity({
    path: '/tienda/bodegon-aurora',
    rawUrl: '/tienda/bodegon-aurora',
    method: 'GET',
    ip: '66.249.66.1',
    userAgent: 'Googlebot/2.1 (+http://www.google.com/bot.html)',
  });
  assert.equal(crawler.allowed, true);
});

test('Custom domain validator and Webhook URL anti-SSRF guard reject internal/shared targets', async () => {
  assert.equal(validateExternalDomainFormat('https://TiendaDemo.com/catalogo').domain, 'tiendademo.com');
  assert.equal(validateExternalDomainFormat('https://TiendaDemo.com/catalogo').valid, true);
  assert.equal(validateExternalDomainFormat('localhost').valid, false);
  assert.equal(validateExternalDomainFormat('192.168.1.50').valid, false);
  assert.equal(validateExternalDomainFormat('demo.pages.dev').valid, false);

  const httpUrl = await assertSafeWebhookTargetUrl('http://example.com/hook');
  assert.equal(httpUrl.safe, false);

  const metadataUrl = await assertSafeWebhookTargetUrl('https://169.254.169.254/latest/meta-data');
  assert.equal(metadataUrl.safe, false);

  const loopbackUrl = await assertSafeWebhookTargetUrl('https://127.0.0.1/hook');
  assert.equal(loopbackUrl.safe, false);

  const nonStdPort = await assertSafeWebhookTargetUrl('https://example.com:8443/hook');
  assert.equal(nonStdPort.safe, false);

  const sig = signWebhookPayload('whsec_demo', '{"ok":true}', 1700000000000);
  assert.match(sig, /^t=1700000000000,v1=[a-f0-9]{64}$/);
});

test('Courier quote and billing HMAC webhook conciliation validate tariffs and signatures', async () => {
  const quote = calculateCourierShippingQuote({
    courier: 'Zoom',
    destinationState: 'Zulia',
    destinationCity: 'Maracaibo',
    weightKg: 3,
    declaredValueUSD: 100,
    isExpress: true,
  });
  assert.equal(quote.ok, true);
  assert.equal(quote.courier, 'Zoom');
  assert.ok(quote.totalUSD > 10);

  const prevSecret = process.env.BILLING_WEBHOOK_SECRET;
  process.env.BILLING_WEBHOOK_SECRET = 'super_secure_billing_secret_2026';
  try {
    const rawBody = JSON.stringify({
      eventId: 'evt_test_001',
      storeId: 'store_abc',
      planTier: 'enterprise',
      billingCycle: 'monthly',
      amountUSD: 59,
      status: 'paid',
    });
    const sig = crypto
      .createHmac('sha256', process.env.BILLING_WEBHOOK_SECRET)
      .update(rawBody, 'utf8')
      .digest('hex');

    assert.equal(verifyBillingWebhookSignature(rawBody, `sha256=${sig}`, process.env.BILLING_WEBHOOK_SECRET), true);
    assert.equal(verifyBillingWebhookSignature(rawBody, 'sha256=deadbeef', process.env.BILLING_WEBHOOK_SECRET), false);

    const badRes = await handleBillingWebhookConciliation(rawBody, 'sha256=wrong');
    assert.equal(badRes.ok, false);
    assert.equal(badRes.status, 401);

    const okRes = await handleBillingWebhookConciliation(rawBody, `sha256=${sig}`);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.conciliated, true);
    assert.equal(okRes.planTier, 'enterprise');
  } finally {
    if (prevSecret === undefined) {
      delete process.env.BILLING_WEBHOOK_SECRET;
    } else {
      process.env.BILLING_WEBHOOK_SECRET = prevSecret;
    }
  }
});

test('RBAC permissions, plan quotas, expiry alerts, pricing tiers, and promo coupons behave deterministically', () => {
  assert.equal(getRolePermissions('cashier').canOperatePos, true);
  assert.equal(getRolePermissions('cashier').canManageTeam, false);
  assert.equal(getRolePermissions('accountant').canViewAccounting, true);
  assert.equal(getRolePermissions('accountant').canManageCatalog, false);

  const starterQuota = checkStorePlanQuota({ planTier: 'starter' }, { products: 60, branches: 1, teamMembers: 2 });
  assert.equal(starterQuota.canAddProduct, false);
  assert.equal(starterQuota.canAddBranch, false);
  assert.equal(starterQuota.canAddTeamMember, false);

  const now = Date.UTC(2026, 0, 10, 0, 0, 0);
  const soon = evaluateStoreSubscriptionExpiry(
    { status: 'active', subscriptionExpiresAt: new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString() },
    now
  );
  assert.equal(soon.isExpired, false);
  assert.equal(soon.isExpiringSoon, true);
  assert.equal(soon.daysRemaining, 3);

  const productPricing = {
    priceUSD: 20,
    flashOfferPriceUSD: 14,
    flashOfferEndsAt: new Date(now + 3600_000).toISOString(),
    wholesaleMinQty: 6,
    wholesalePriceUSD: 12,
  };
  assert.equal(getEffectiveStoreProductPrice(productPricing, 1, now).pricingMode, 'flash_offer');
  assert.equal(getEffectiveStoreProductPrice(productPricing, 6, now).pricingMode, 'wholesale');
  assert.equal(getEffectiveStoreProductPrice(productPricing, 1, now + 7200_000).pricingMode, 'regular');

  const coupon = {
    id: 'WELCOME20',
    storeId: 's1',
    ownerUid: 'u1',
    code: 'WELCOME20',
    title: '20% Bienvenida',
    discountType: 'percent' as const,
    discountValue: 20,
    minOrderUSD: 25,
    maxUses: 10,
    usedCount: 2,
    isActive: true,
    createdAt: '',
    updatedAt: '',
  };
  assert.equal(calculatePromoCouponDiscount(coupon, 20, now).valid, false);
  const applied = calculatePromoCouponDiscount(coupon, 50, now);
  assert.equal(applied.valid, true);
  assert.equal(applied.discountUSD, 10);

  assert.equal(
    makeTeamMembershipDocId('store_1', 'Cajero.Uno+Test@Gmail.com'),
    'store_1__cajero_uno_test_gmail_com'
  );
});
