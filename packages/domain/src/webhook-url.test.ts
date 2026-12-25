import { expect, test } from 'vitest';
import {
  webhookRedirectIsAllowed,
  webhookUrlIsAllowed,
} from './webhook-url.js';

test('an https public URL is allowed', () => {
  expect(
    webhookUrlIsAllowed({
      url: 'https://hooks.example.com/monvra',
      allowLoopbackHttp: false,
    }),
  ).toBe(true);
});

test('a private, link-local, or metadata URL is refused', () => {
  expect(
    webhookUrlIsAllowed({
      url: 'https://10.0.0.8/hook',
      allowLoopbackHttp: true,
    }),
  ).toBe(false);
  expect(
    webhookUrlIsAllowed({
      url: 'https://192.168.1.20/hook',
      allowLoopbackHttp: true,
    }),
  ).toBe(false);
  expect(
    webhookUrlIsAllowed({
      url: 'https://169.254.1.1/hook',
      allowLoopbackHttp: true,
    }),
  ).toBe(false);
  expect(
    webhookUrlIsAllowed({
      url: 'https://169.254.169.254/latest/meta-data',
      allowLoopbackHttp: true,
    }),
  ).toBe(false);
});

test('loopback http is allowed only when local dogfood permits it', () => {
  expect(
    webhookUrlIsAllowed({
      url: 'http://127.0.0.1:8787/hook',
      allowLoopbackHttp: false,
    }),
  ).toBe(false);
  expect(
    webhookUrlIsAllowed({
      url: 'http://127.0.0.1:8787/hook',
      allowLoopbackHttp: true,
    }),
  ).toBe(true);
  expect(
    webhookUrlIsAllowed({
      url: 'http://localhost:4173/hook',
      allowLoopbackHttp: true,
    }),
  ).toBe(true);
});

test('a redirect onto a refused address is not allowed', () => {
  expect(
    webhookRedirectIsAllowed({
      url: 'https://169.254.169.254/latest/meta-data',
      allowLoopbackHttp: true,
    }),
  ).toBe(false);
  expect(
    webhookRedirectIsAllowed({
      url: 'https://hooks.example.com/monvra',
      allowLoopbackHttp: false,
    }),
  ).toBe(true);
});
