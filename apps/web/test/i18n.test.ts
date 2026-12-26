import assert from 'node:assert/strict';
import { test } from 'node:test';

import { localePath, stripBasePath } from '../src/i18n/index.ts';

test('localePath defaults to the site root base path', () => {
  assert.equal(localePath('en', '/'), '/');
  assert.equal(localePath('en', '/races/hk-marathon-2027/'), '/races/hk-marathon-2027/');
  assert.equal(localePath('en', '/sources/'), '/sources/');
  assert.equal(localePath('zh-HK', '/'), '/zh-hk/');
  assert.equal(
    localePath('zh-HK', '/races/hk-marathon-2027/'),
    '/zh-hk/races/hk-marathon-2027/',
  );
  assert.equal(localePath('zh-HK', '/sources/'), '/zh-hk/sources/');
  assert.equal(localePath('en'), '/');
  assert.equal(localePath('zh-HK'), '/zh-hk/');
  assert.equal(localePath('en', 'sources/'), '/sources/');
});

test('localePath prefixes every route with /mynextrace when configured', () => {
  const basePath = '/mynextrace';
  assert.equal(localePath('en', '/', basePath), '/mynextrace/');
  assert.equal(localePath('zh-HK', '/', basePath), '/mynextrace/zh-hk/');
  assert.equal(
    localePath('en', '/races/hk-marathon-2027/', basePath),
    '/mynextrace/races/hk-marathon-2027/',
  );
  assert.equal(
    localePath('zh-HK', '/races/hk-marathon-2027/', basePath),
    '/mynextrace/zh-hk/races/hk-marathon-2027/',
  );
  assert.equal(localePath('en', '/sources/', basePath), '/mynextrace/sources/');
  assert.equal(
    localePath('zh-HK', '/sources/', basePath),
    '/mynextrace/zh-hk/sources/',
  );
});

test('localePath normalizes base paths with trailing slashes or missing leading slashes', () => {
  assert.equal(localePath('en', '/', '/mynextrace/'), '/mynextrace/');
  assert.equal(localePath('zh-HK', '/sources/', '/mynextrace/'), '/mynextrace/zh-hk/sources/');
  assert.equal(localePath('en', '/', 'mynextrace'), '/mynextrace/');
  assert.equal(localePath('zh-HK', '/', ''), '/zh-hk/');
});

test('stripBasePath removes only the configured base prefix', () => {
  assert.equal(stripBasePath('/mynextrace/', '/mynextrace'), '/');
  assert.equal(stripBasePath('/mynextrace', '/mynextrace'), '/');
  assert.equal(
    stripBasePath('/mynextrace/zh-hk/races/hk-marathon-2027/', '/mynextrace'),
    '/zh-hk/races/hk-marathon-2027/',
  );
  assert.equal(stripBasePath('/races/hk-marathon-2027/', '/'), '/races/hk-marathon-2027/');
  assert.equal(stripBasePath('/races/hk-marathon-2027/', '/mynextrace'), '/races/hk-marathon-2027/');
  assert.equal(stripBasePath('/mynextrace-extra/', '/mynextrace'), '/mynextrace-extra/');
});
