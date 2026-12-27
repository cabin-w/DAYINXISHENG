import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DEMO_PLAYLIST } from '../../src/data/demo';
import { SAMPLE_REPORT } from '../../src/data/sampleReport';

/**
 * E2E mocks:
 *  - local OpenAI-compatible endpoint: http://127.0.0.1:4317/v1/chat/completions
 *    (real CORS, real streaming SSE; configured by seeding localStorage so the
 *    two-provider UI is not bypassed in production)
 *  - public NetEase API mirrors and Microlink: page.route in the built-in tests
 *    (the live mirrors were validated separately against 2018 / 11,000 tracks).
 */
const PORT = 4317;
const API_KEY = 'sk-e2e-secret';
const PUBLIC_API = 'https://zm.wwoyun.cn';
const llmCalls: Array<Record<string, unknown>> = [];
let server: Server;
let badJsonServed = false;

const rawEvidence = (items: Array<{ track: { analysisIndex: number }; note: string }>) =>
  items.map((item) => ({ track: item.track.analysisIndex, note: item.note }));

/** The exact public contract, derived from the grounded sample fixture. */
const sampleRawReport = {
  meta: {
    title: SAMPLE_REPORT.meta.title,
    subtitle: SAMPLE_REPORT.meta.subtitle,
    archetype: SAMPLE_REPORT.meta.archetype,
    archetypeEn: SAMPLE_REPORT.meta.archetypeEn,
    essence: SAMPLE_REPORT.meta.essence,
    keywords: SAMPLE_REPORT.meta.keywords,
    trackCount: SAMPLE_REPORT.meta.trackCount,
    artistCount: SAMPLE_REPORT.meta.artistCount,
    yearRange: SAMPLE_REPORT.meta.yearRange,
    medianYear: SAMPLE_REPORT.meta.medianYear,
  },
  overview: SAMPLE_REPORT.overview,
  charts: SAMPLE_REPORT.charts,
  genreAnalysis: SAMPLE_REPORT.genreAnalysis,
  aestheticProfile: {
    dimensions: SAMPLE_REPORT.aestheticProfile.dimensions,
    coreTaste: { ...SAMPLE_REPORT.aestheticProfile.coreTaste, evidence: rawEvidence(SAMPLE_REPORT.aestheticProfile.coreTaste.evidence) },
    extendedTaste: { ...SAMPLE_REPORT.aestheticProfile.extendedTaste, evidence: rawEvidence(SAMPLE_REPORT.aestheticProfile.extendedTaste.evidence) },
    independentTaste: { ...SAMPLE_REPORT.aestheticProfile.independentTaste, evidence: rawEvidence(SAMPLE_REPORT.aestheticProfile.independentTaste.evidence) },
  },
  hiddenPatterns: SAMPLE_REPORT.hiddenPatterns.map((pattern) => ({
    ...pattern,
    evidence: rawEvidence(pattern.evidence),
  })),
  tensions: SAMPLE_REPORT.tensions.map((tension) => ({
    ...tension,
    evidence: tension.evidence.map((track) => track.analysisIndex),
  })),
  chapters: SAMPLE_REPORT.chapters.map((chapter) => ({
    ...chapter,
    evidence: rawEvidence(chapter.evidence),
  })),
  highlights: SAMPLE_REPORT.highlights.map((highlight) => ({
    track: highlight.track.analysisIndex,
    title: highlight.title,
    reason: highlight.reason,
  })),
  blindSpots: SAMPLE_REPORT.blindSpots,
  closing: SAMPLE_REPORT.closing,
  finalReview: SAMPLE_REPORT.finalReview,
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '600',
};

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sseChunk(content: string, finishReason: string | null = null): string {
  const payload = JSON.stringify({
    choices: [{ delta: content ? { content } : {}, finish_reason: finishReason }],
  });
  return `data: ${payload}\n\n`;
}

async function startMockServer(): Promise<void> {
  server = createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
    if (req.method !== 'POST' || url.pathname !== '/v1/chat/completions') {
      sendJson(res, 404, { error: { message: 'unknown mock route' } });
      return;
    }
    const raw = await readBody(req);
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      sendJson(res, 400, { error: { message: 'bad json' } });
      return;
    }
    llmCalls.push({
      ...body,
      headers: {
        authorization: req.headers.authorization,
        contentType: req.headers['content-type'],
      },
    });
    if (req.headers.authorization !== `Bearer ${API_KEY}`) {
      sendJson(res, 401, { error: { message: 'invalid test key' } });
      return;
    }
    const model = String(body.model ?? '');
    if (model === 'mock-401') {
      sendJson(res, 401, { error: { message: 'invalid test key' } });
      return;
    }
    if (body.stream === false) {
      sendJson(res, 200, { choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] });
      return;
    }
    res.writeHead(200, {
      ...corsHeaders,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.on('error', () => undefined);
    if (model === 'mock-bad-json' && !badJsonServed) {
      badJsonServed = true;
      res.write(sseChunk('{"meta": "欠了点什么"', 'stop'));
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    const text = JSON.stringify(sampleRawReport);
    const slow = model === 'mock-slow';
    const pieces = slow ? 12 : 20;
    for (let i = 0; i < pieces; i += 1) {
      if (res.destroyed) return;
      const start = Math.floor((i * text.length) / pieces);
      const end = Math.floor(((i + 1) * text.length) / pieces);
      res.write(sseChunk(text.slice(start, end)));
      await delay(slow ? 160 : 20);
    }
    res.write(sseChunk('', 'stop'));
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));
}

test.beforeAll(async () => {
  await startMockServer();
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test.beforeEach(() => {
  llmCalls.length = 0;
  badJsonServed = false;
});

type TestPage = import('@playwright/test').Page;

async function seedLLM(
  page: TestPage,
  options: { model?: string; key?: string; providerId?: string } = {},
): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    (settings) => {
      localStorage.setItem('earscope.settings.v1', JSON.stringify(settings));
    },
    {
      providerId: options.providerId ?? 'deepseek',
      apiBase: `http://127.0.0.1:${PORT}/v1`,
      apiKey: options.key ?? API_KEY,
      model: options.model ?? 'mock-report',
      lens: 'balanced',
      rememberKey: true,
    },
  );
  await page.reload({ waitUntil: 'networkidle' });
}

async function submitPlaylist(page: TestPage, link: string): Promise<void> {
  await page.getByLabel('公开歌单分享链接或分享文案').fill(link);
  await page.getByRole('button', { name: '生成报告', exact: true }).click();
}

async function waitForReport(page: TestPage): Promise<void> {
  await expect(page.locator('.report-hero__title')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.report-hero__title')).toHaveText(SAMPLE_REPORT.meta.title);
}

interface MockPlaylist {
  name: string;
  tracks: Array<{
    id: number;
    name: string;
    ar: Array<{ name: string }>;
    al?: { name: string };
    publishTime?: number;
  }>;
  trackCount?: number;
  trackIds?: number[];
  returnedTracks?: Array<{
    id: number;
    name: string;
    ar: Array<{ name: string }>;
    al?: { name: string };
    publishTime?: number;
  }>;
}

function rawFromDemo(): MockPlaylist['tracks'] {
  return DEMO_PLAYLIST.tracks.map((track, index) => ({
    id: 200000 + index,
    name: track.title,
    ar: track.artists.map((name) => ({ name })),
    al: { name: ['夜色留声 A', '夜色留声 B', '夜色留声 C', '夜色留声 D'][index % 4] },
    publishTime: Date.UTC(2024 - index, 5, 1),
  }));
}

function rawBig(count: number): MockPlaylist['tracks'] {
  return Array.from({ length: count }, (_, index) => {
    const seed = DEMO_PLAYLIST.tracks[index % DEMO_PLAYLIST.tracks.length];
    return {
      id: 300000 + index,
      name:
        index < DEMO_PLAYLIST.tracks.length
          ? seed.title
          : `${seed.title} · ${Math.floor(index / DEMO_PLAYLIST.tracks.length) + 1}`,
      ar: seed.artists.map((name) => ({ name })),
      al: { name: `超大歌单 · 第${Math.floor(index / 40) + 1}辑` },
      publishTime: Date.UTC(2026 - Math.floor(index / 60), 5, 1),
    };
  });
}

async function installNeteaseMock(page: TestPage, playlists: Record<string, MockPlaylist>) {
  const state = { detailCalls: 0, pageCalls: 0, paths: [] as string[] };
  await page.route(`${PUBLIC_API}/**`, async (route) => {
    const url = new URL(route.request().url());
    state.paths.push(`${url.pathname}${url.search}`);
    let payload: unknown = { code: 404, message: 'mock playlist not found' };
    const id = url.searchParams.get('id') ?? '';
    const playlist = playlists[id];
    if (url.pathname === '/playlist/detail') {
      state.detailCalls += 1;
      if (playlist) {
        const ids = playlist.trackIds ?? playlist.tracks.map((track) => track.id);
        payload = {
          code: 200,
          playlist: {
            name: playlist.name,
            trackCount: playlist.trackCount ?? ids.length,
            trackIds: ids.map((value) => ({ id: value })),
          },
        };
      }
    } else if (url.pathname === '/playlist/track/all') {
      state.pageCalls += 1;
      if (playlist) {
        const source = playlist.returnedTracks ?? playlist.tracks;
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? 1000);
        payload = { code: 200, songs: source.slice(offset, offset + limit) };
      }
    }
    await route.fulfill({
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    });
  });
  return state;
}

async function installMicrolinkMock(page: TestPage, targetId: string) {
  const targets: string[] = [];
  await page.route('https://api.microlink.io/**', async (route) => {
    const target = new URL(route.request().url()).searchParams.get('url') ?? '';
    targets.push(target);
    await route.fulfill({
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        status: 'success',
        data: { url: `https://music.163.com/playlist?id=${targetId}`, title: '分享的歌单' },
      }),
    });
  });
  return targets;
}

function txtFor(tracks: Array<{ name?: string; title?: string; ar?: Array<{ name: string }>; artists?: string[] }>) {
  return tracks
    .map((track) => {
      const title = track.name ?? track.title ?? '';
      const artists = (track.ar?.map((artist) => artist.name) ?? track.artists ?? []).join(' / ');
      return artists ? `${title} - ${artists}` : title;
    })
    .join('\r\n');
}

  test.describe('大音希声 — mobile-first end-to-end journeys', () => {
  test('landing: two explicit source modes, unified type and the new footer credits', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('大音希声 · 从声音中描摹审美的脉络');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('大音希声');
    await expect(page.locator('.hero__pinyin')).toHaveText('DA YIN XI SHENG');
    await expect(page.locator('.stage__sub')).toHaveText('从声音中描摹审美的脉络');
    await expect(page.locator('.stage__eyebrow')).toHaveCount(0);
    await expect(page.getByText('音乐审美取向脉络')).toHaveCount(0);
    await expect(page.getByText('音乐审美画像')).toHaveCount(0);
    await expect(page.locator('.brand-seal')).toHaveText('声');
    await expect(page.locator('.brand .brand-mark')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '生成报告', exact: true })).toBeVisible();
    await expect(page.getByText('示例报告')).toHaveCount(0);
    await expect(page.getByText('耳界')).toHaveCount(0);
    await expect(page.getByText('EARSCOPE')).toHaveCount(0);
    await expect(page.locator('.topbar__sample')).toHaveCount(0);
    await expect(page.locator('.source-tab')).toHaveCount(2);
    await expect(page.locator('.source-tab').nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.source-tab').nth(1)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.conn-chip')).toHaveCount(1);
    await expect(page.locator('.conn-chip')).toContainText('模型 未配置');
    await expect(page.locator('.stage__meta')).not.toContainText('上传 TXT');
    await expect(page.locator('.home-foot a').filter({ hasText: 'GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/cabin-w',
    );
    await expect(page.locator('.home-foot')).toContainText('基于');
    await expect(page.locator('.home-foot a').filter({ hasText: 'GoMusic' })).toHaveAttribute(
      'href',
      'https://github.com/Bistutu/GoMusic',
    );
    await expect(page.locator('.home-foot a').filter({ hasText: 'CloudMusicFree' })).toHaveAttribute(
      'href',
      'https://github.com/Wang-Anyi/CloudMusicFree',
    );
    await expect(page.locator('.home-foot')).not.toContainText('鸣谢');
    await expect(page.locator('.home-foot')).not.toContainText('纯前端');
    await expect(page.locator('.home-foot')).not.toContainText('仅存本机');
    await expect(page.locator('.home-foot')).toContainText('MIT-NC');

    // "GoMusic TXT" and the model status share exactly the same type treatment.
    const type = await page.evaluate(() => {
      const tab = getComputedStyle(document.querySelector('.source-tab') as Element);
      const chip = getComputedStyle(document.querySelector('.conn-chip') as Element);
      return {
        tab: [tab.fontFamily, tab.fontSize, tab.fontWeight, tab.letterSpacing].join('|'),
        chip: [chip.fontFamily, chip.fontSize, chip.fontWeight, chip.letterSpacing].join('|'),
      };
    });
    expect(type.tab).toBe(type.chip);

    // The second mode is explicit, with its own single action and GoMusic link.
    await page.locator('.source-tab').nth(1).click();
    await expect(page.locator('.source-tab').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.composer--txt')).toBeVisible();
    await expect(page.getByRole('button', { name: '选择 TXT 并生成' })).toBeVisible();
    await expect(page.locator('.stage__meta a').filter({ hasText: '去 GoMusic 下载 TXT' })).toHaveAttribute(
      'href',
      'https://music.unmeta.cn/',
    );
    await expect(page.locator('.conn-chip')).toContainText('模型 未配置');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await page.locator('.source-tab').nth(0).click();
    await expect(page.getByLabel('公开歌单分享链接或分享文案')).toBeVisible();

    // The Minimalism style-sample card is reproduced 1:1 from the reference.
    await page.goto('/style-sample.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.sd-min small')).toHaveText('No. 07 — 极简');
    await expect(page.locator('.sd-min h4')).toHaveText('少，即是多。');
    await expect(page.locator('.sd-min p')).toHaveText('Less, but better.');
    await expect(page.locator('.sd-min a')).toHaveText('了解更多 →');
    const sample = await page.evaluate(() => {
      const box = document.querySelector('.sd-min') as HTMLElement;
      const small = getComputedStyle(document.querySelector('.sd-min small') as Element);
      const h4 = getComputedStyle(document.querySelector('.sd-min h4') as Element);
      const p = getComputedStyle(document.querySelector('.sd-min p') as Element);
      const a = getComputedStyle(document.querySelector('.sd-min a') as Element);
      const bs = getComputedStyle(box);
      return {
        height: Math.round(box.getBoundingClientRect().height),
        background: bs.backgroundColor,
        gap: bs.rowGap,
        smallSize: small.fontSize,
        smallTrack: small.letterSpacing,
        smallColor: small.color,
        h4Size: h4.fontSize,
        h4Weight: h4.fontWeight,
        h4Track: h4.letterSpacing,
        h4Color: h4.color,
        pSize: p.fontSize,
        pStyle: p.fontStyle,
        pColor: p.color,
        aSize: a.fontSize,
        aBottom: a.borderBottomWidth,
        aMarginTop: a.marginTop,
      };
    });
    expect(sample).toMatchObject({
      height: 250,
      background: 'rgb(250, 250, 249)',
      gap: '8px',
      smallSize: '11px',
      smallTrack: '2.2px',
      smallColor: 'rgb(168, 162, 158)',
      h4Size: '38px',
      h4Weight: '300',
      h4Track: '-0.76px',
      h4Color: 'rgb(28, 25, 23)',
      pSize: '13px',
      pStyle: 'italic',
      pColor: 'rgb(120, 113, 108)',
      aSize: '12px',
      aBottom: '1px',
      aMarginTop: '14px',
    });
  });

  test('settings: two providers only, no model name field, persistence, key controls and clearing', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await seedLLM(page, { key: '' });
    await submitPlaylist(page, 'https://music.163.com/playlist?id=19723756');

    // Missing key opens the sheet on the model section; only two providers exist.
    await expect(page.locator('.settings-sheet')).toBeVisible();
    await expect(page.locator('.sheet-notice')).toContainText('API Key');
    await expect(page.getByLabel(/^API Key/)).toBeFocused();
    await expect(page.locator('.provider-chip')).toHaveCount(2);
    await expect(page.locator('.provider-chip').nth(0)).toContainText('DeepSeek');
    await expect(page.locator('.provider-chip').nth(1)).toContainText('OpenAI API');
    await expect(page.getByRole('button', { name: '通义千问' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '自定义' })).toHaveCount(0);
    await expect(page.getByLabel('API 地址')).toHaveCount(0);
    await expect(page.locator('.settings-sheet h2')).toHaveText('设置');
    await expect(page.locator('.settings-sheet')).not.toContainText('解析已内置');
    await expect(page.locator('.settings-sheet')).not.toContainText('仅保存在本机');
    await expect(page.locator('.sheet-statusbar')).toHaveCount(0);
    await expect(page.locator('.parser-option')).toHaveCount(0);
    await expect(page.getByLabel('GoMusic 解析地址')).toHaveCount(0);
    await expect(page.getByLabel('模型名称')).toHaveCount(0);
    await expect(page.locator('.provider-hint')).toContainText('默认模型 deepseek-chat');
    await expect(page.locator('.sheet-colophon')).toContainText('基于');
    await expect(page.locator('.sheet-colophon')).toContainText('GoMusic');
    await expect(page.locator('.sheet-colophon')).toContainText('CloudMusicFree');
    await expect(page.locator('.sheet-colophon')).not.toContainText('耳界');
    await expect(page.locator('.sheet-colophon')).not.toContainText('鸣谢');

    await page.getByLabel(/^API Key/).fill(API_KEY);
    await page.getByRole('button', { name: '测试模型连接' }).click();
    await expect(page.locator('.test-result--ok').last()).toContainText('接口已响应');
    const llmTestCall = llmCalls.at(-1);
    expect(llmTestCall).toMatchObject({ model: 'mock-report', stream: false, max_tokens: 16 });
    expect((llmTestCall?.headers as Record<string, unknown>).authorization).toBe(`Bearer ${API_KEY}`);

    // Auto-save and key persistence across reload (model is chosen automatically).
    await page.getByRole('button', { name: '完成' }).click();
    await expect
      .poll(async () => (await page.evaluate(() => localStorage.getItem('earscope.settings.v1'))) ?? '')
      .toContain(API_KEY);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.topbar__settings')).toHaveAttribute('title', '连接已就绪');
    await expect(page.locator('.conn-chip')).toContainText('DeepSeek');

    // API key visibility toggle.
    await page.locator('.topbar__settings').click();
    await expect(page.getByLabel(/^API Key/)).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: '显示 API Key' }).click();
    await expect(page.getByLabel(/^API Key/)).toHaveAttribute('type', 'text');
    await expect(page.getByLabel(/^API Key/)).toHaveValue(API_KEY);
    await page.getByRole('button', { name: '隐藏 API Key' }).click();

    // Turning "remember key" off strips it from localStorage while keeping other settings.
    await page.getByRole('switch', { name: '在此设备保存 API Key' }).click();
    await expect
      .poll(async () => (await page.evaluate(() => localStorage.getItem('earscope.settings.v1'))) ?? '')
      .not.toContain(API_KEY);
    const afterForget = await page.evaluate(() => localStorage.getItem('earscope.settings.v1'));
    expect(afterForget).toContain('mock-report');
    await page.getByRole('button', { name: '完成' }).click();

    // Clear all local data with the inline confirmation.
    await page.locator('.topbar__settings').click();
    await page.getByRole('button', { name: '清除本机数据' }).click();
    await expect(page.locator('.data-confirm')).toBeVisible();
    await page.getByRole('button', { name: '取消' }).click();
    await expect(page.locator('.data-confirm')).toHaveCount(0);
    await page.getByRole('button', { name: '清除本机数据' }).click();
    await page.getByRole('button', { name: '确认清除' }).click();
    await expect(page.locator('.settings-sheet')).toHaveCount(0);
    await expect(page.locator('.toast')).toContainText('本机数据已清除');
    const cleared = await page.evaluate(() => ({
      report: localStorage.getItem('earscope.report.v1'),
      settings: localStorage.getItem('earscope.settings.v1'),
    }));
    expect(cleared.report).toBeNull();
    expect(cleared.settings ?? '').not.toContain(API_KEY);
    await expect(page.locator('.hero__title')).toBeVisible();
  });

  test('built-in NetEase: verified 26-track direct link, short link, 1205-track pagination and QQ fallback guidance', async ({
    page,
  }) => {
    await seedLLM(page);
    const netease = await installNeteaseMock(page, {
      '19723756': { name: '夜色留声', tracks: rawFromDemo() },
      '19723757': { name: '夜色留声 · 短链', tracks: rawFromDemo() },
      '2605912264': { name: '超大歌单', tracks: rawBig(1205) },
    });
    const metaTargets = await installMicrolinkMock(page, '19723757');

    // 1) Direct link: detail + track/all via the public mirror; no GoMusic, no Microlink.
    await submitPlaylist(
      page,
      '分享歌单: 夜色留声 https://music.163.com/playlist?id=19723756 (@网易云音乐)',
    );
    await waitForReport(page);
    expect(netease.detailCalls).toBe(1);
    expect(netease.pageCalls).toBe(1);
    expect(metaTargets).toHaveLength(0);
    expect(llmCalls).toHaveLength(1);
    const firstMessages = llmCalls[0].messages as Array<{ role: string; content: string }>;
    expect(firstMessages[1].content).toContain('[26]');
    expect(firstMessages[1].content).toContain('歌单数据底稿');
    expect(firstMessages[1].content).toContain('年代分布');
    expect(firstMessages[1].content).toContain('重复艺人与谱系');
    expect(firstMessages[1].content).toContain('艺人集中度');
    expect(firstMessages[1].content).toContain('2024');
    await expect(page.locator('.report-cover__meta')).toContainText('《夜色留声》');
    await expect(page.locator('.report-cover__meta')).toContainText('网易云音乐');
    await expect(page.locator('.report-cover__meta')).toContainText('26 首');
    await expect(page.locator('.report-verified')).toContainText('26 / 26 首 · 已确认完整');
    await expect(page.locator('.report-notice--warn')).toHaveCount(0);
    await expect(page.locator('.report-notice--info')).toHaveCount(0);
    await expect(page.locator('.report-dock__link')).toHaveCount(9);
    await expect(page.locator('.report-dock__link').nth(3)).toContainText('画像');
    await expect(page.locator('.data-brief')).toContainText('年代倾向');
    await expect(page.locator('.data-brief')).toContainText('重复艺人');
    await expect(page.locator('.data-brief')).toContainText('集中度线索');
    await expect(page.locator('.data-brief')).toContainText('专辑集中度');
    await expect(page.locator('.data-brief')).toContainText('2024');
    await expect(page.locator('.report-cover__stats')).toContainText('26');
    await expect(page.locator('.report-keywords li')).toHaveCount(6);
    await expect(page.locator('.observation')).toHaveCount(3);
    await expect(page.locator('.chart-block')).toHaveCount(4);
    await expect(page.locator('.chart-block').filter({ hasText: '主要流派' })).toBeVisible();
    await expect(page.locator('.genre-entry')).toHaveCount(3);
    await expect(page.locator('.dimension-row')).toHaveCount(5);
    await expect(page.locator('.taste-tier')).toHaveCount(3);
    await expect(page.locator('.pattern')).toHaveCount(2);
    await expect(page.locator('.tension')).toHaveCount(2);
    await expect(page.locator('.chapter')).toHaveCount(4);
    await expect(page.locator('.highlight-card')).toHaveCount(3);
    await expect(page.locator('.blindspot')).toHaveCount(2);
    await expect(page.locator('.final-review')).toContainText('把怀旧当成材料');
    await expect(page.locator('.report-dock__link').nth(8)).toContainText('点评');

    // 2) 163cn.tv short link -> Microlink expansion -> verified full path.
    await page.locator('.topbar .brand').click();
    await expect(page.locator('.composer')).toBeVisible();
    await submitPlaylist(page, '分享歌单: 2023.9.11 https://163cn.tv/zoIxm3 (@网易云音乐)');
    await waitForReport(page);
    expect(metaTargets.some((target) => target.includes('163cn.tv/zoIxm3'))).toBe(true);
    await expect(page.locator('.report-cover__meta')).toContainText('《夜色留声 · 短链》');
    await expect(page.locator('.report-verified')).toContainText('26 / 26 首 · 已确认完整');

    // 3) 1205-song playlist: 2 pages of track/all, verified 1205/1205, and all sent for analysis.
    await page.locator('.topbar .brand').click();
    await submitPlaylist(page, 'https://music.163.com/playlist?id=2605912264');
    await waitForReport(page);
    expect(netease.pageCalls).toBe(4);
    expect(netease.paths.some((path) => path.includes('offset=1000'))).toBe(true);
    const bigMessages = llmCalls[2].messages as Array<{ role: string; content: string }>;
    expect(bigMessages[1].content).not.toContain('本次为抽样');
    expect(bigMessages[1].content).toContain('[1205]');
    await expect(page.locator('.report-cover__meta')).toContainText('《超大歌单》');
    await expect(page.locator('.report-cover__meta')).toContainText('1,205 首');
    await expect(page.locator('.report-verified')).toContainText('1,205 / 1,205 首 · 已确认完整');
    await expect(page.locator('.report-notice--info')).toHaveCount(0);
    await expect(page.locator('.report-notice--warn')).toHaveCount(0);
    await expect(page.locator('.data-brief')).toContainText('年代分布');
    await expect(page.locator('.data-brief')).toContainText('集中度线索');
    await expect(page.locator('.data-brief')).toContainText('1,205');
    await expect(bigMessages[1].content).toContain('歌单数据底稿');

    // 4) QQ link: built-in is NetEase-only; the fallback is a GoMusic TXT, not a URL field.
    await page.locator('.topbar .brand').click();
    await submitPlaylist(page, 'https://y.qq.com/n/ryqq/playlist/9280950805');
    await expect(page.locator('.run-panel--error')).toBeVisible();
    await expect(page.locator('.run-error__title')).toHaveText('内置解析目前只支持网易云音乐');
    await expect(page.locator('.run-error__detail')).toContainText('QQ 音乐');
    await expect(page.locator('.run-error__fallback')).toContainText('去 GoMusic 粘贴同一链接');
    await expect(page.locator('.run-error__fallback a').filter({ hasText: '去 GoMusic 下载 TXT' })).toHaveAttribute(
      'href',
      'https://music.unmeta.cn/',
    );
    await expect(page.getByRole('button', { name: '上传歌单 TXT' })).toBeVisible();
    expect(llmCalls).toHaveLength(3);
  });

  test('GoMusic TXT fallback: upload from the error panel, 180-song full analysis, export, copy, reload and resume', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await seedLLM(page);
    await installNeteaseMock(page, {});
    await page.goto('/');
    await submitPlaylist(page, 'https://y.qq.com/n/ryqq/playlist/9280950805');
    await expect(page.locator('.run-panel--error')).toBeVisible();

    const big = rawBig(180);
    const txt = txtFor(
      big.map((track) => ({ name: track.name, ar: track.ar })),
    );
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '上传歌单 TXT' }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: '我的大歌单.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(`\ufeff${txt}`, 'utf8'),
    });
    await waitForReport(page);
    expect(llmCalls).toHaveLength(1);
    const messages = llmCalls[0].messages as Array<{ role: string; content: string }>;
    expect(messages[1].content).not.toContain('本次为抽样');
    expect(messages[1].content).toContain('[180]');
    await expect(page.locator('.report-cover__meta')).toContainText('《我的大歌单》');
    await expect(page.locator('.report-cover__meta')).toContainText('GoMusic TXT');
    await expect(page.locator('.report-cover__meta')).toContainText('180 首');
    await expect(page.locator('.report-verified')).toContainText('上传 TXT · 已解析 180 首');
    await expect(page.locator('.report-notice--info')).toHaveCount(0);
    await expect(page.locator('.report-notice--warn')).toHaveCount(0);
    expect(messages[1].content).toContain('这份来源没有提供发行年份');
    await expect(page.locator('.data-brief')).toContainText('这份 TXT 不含发行年份');
    await expect(page.locator('.data-brief')).toContainText('重复艺人');
    await expect(page.locator('.report-dock__link')).toHaveCount(9);

    // Markdown export stays clean (no coverage/disclaimer paragraphs); clipboard summary stays clean.
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载 Markdown 报告' }).click();
    const download = await downloadPromise;
    const markdown = await readFile((await download.path()) as string, 'utf8');
    expect(markdown).toContain('**曲目**：180 首');
    expect(markdown).toContain('## 数据底稿');
    expect(markdown).toContain('这份 TXT 不含发行年份');
    expect(download.suggestedFilename()).toMatch(/^审美侧写-.*\.md$/);
    expect(markdown).not.toContain('精读');
    expect(markdown).not.toContain('未能确认');
    expect(markdown).not.toContain('完整性说明');
    expect(markdown).not.toContain(API_KEY);
    await page.getByRole('button', { name: '复制摘要' }).click();
    await expect(page.locator('.toast')).toContainText('摘要已复制');
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toContain('《白昼与余音》');
    expect(clipboard).not.toContain(API_KEY);

    // Reload restores the report; home offers it as "resume".
    await page.reload({ waitUntil: 'networkidle' });
    await waitForReport(page);
    await page.locator('.topbar .brand').click();
    await expect(page.locator('.resume-strip')).toContainText('白昼与余音');
    await page.locator('.resume-strip').click();
    await waitForReport(page);

    // A bad TXT is rejected with a readable toast and does not start a run.
    await page.locator('.topbar .brand').click();
    await page.locator('.source-tab').nth(1).click();
    const badChooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '选择 TXT 并生成' }).click();
    const badChooser = await badChooserPromise;
    await badChooser.setFiles({ name: '空的.txt', mimeType: 'text/plain', buffer: Buffer.from('   \n') });
    await expect(page.locator('.toast')).toContainText('没有读到歌单');
    await expect(page.locator('.run-panel')).toHaveCount(0);
    await expect(page.locator('.composer--txt')).toBeVisible();
  });

  test('model errors are recoverable: bad JSON retries from cached playlist, 401 guidance without leaking the key', async ({
    page,
  }) => {
    await seedLLM(page, { model: 'mock-bad-json' });
    const netease = await installNeteaseMock(page, {
      '19723756': { name: '夜色留声', tracks: rawFromDemo() },
    });
    await submitPlaylist(page, 'https://music.163.com/playlist?id=19723756');
    await expect(page.locator('.run-panel--error')).toBeVisible();
    await expect(page.locator('.run-error__title')).toHaveText('模型交回的稿子格式不对');
    await expect(page.locator('.run-error__kept')).toContainText('重试时不必再次解析');
    await expect(page.locator('.run-error__fallback')).toHaveCount(0);
    expect(netease.detailCalls).toBe(1);
    expect(netease.pageCalls).toBe(1);
    const callsAfterBad = llmCalls.length;

    // Open settings, close, then retry: the retry reuses the parsed playlist (no new detail/page requests).
    await page.getByRole('button', { name: '检查模型连接' }).click();
    await expect(page.locator('.settings-sheet')).toBeVisible();
    await expect(page.getByLabel('模型名称')).toHaveCount(0);
    await expect(page.locator('.provider-hint')).toContainText('默认模型');
    await page.getByRole('button', { name: '完成' }).click();
    await page.getByRole('button', { name: '再试一次' }).click();
    await waitForReport(page);
    expect(netease.detailCalls).toBe(1);
    expect(netease.pageCalls).toBe(1);
    expect(llmCalls.length).toBe(callsAfterBad + 1);

    // 401 from the model: explain, keep retry/settings, never echo the key.
    await page.locator('.topbar .brand').click();
    await page.evaluate(() => {
      const raw = localStorage.getItem('earscope.settings.v1');
      if (!raw) throw new Error('settings missing');
      const stored = JSON.parse(raw) as Record<string, unknown>;
      stored.model = 'mock-401';
      localStorage.setItem('earscope.settings.v1', JSON.stringify(stored));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await submitPlaylist(page, 'https://music.163.com/playlist?id=19723756');
    await expect(page.locator('.run-error__title')).toHaveText('API Key 没有通过验证');
    await expect(page.locator('.run-error__detail')).toContainText('invalid test key');
    await expect(page.locator('.run-panel--error')).not.toContainText(API_KEY);
    await expect(page.getByRole('button', { name: '检查模型连接' })).toBeVisible();
    await expect(page.getByRole('button', { name: '再试一次' })).toBeVisible();
  });

  test('a stalled stream can be cancelled and leaves the form and previous report untouched', async ({
    page,
  }) => {
    await seedLLM(page, { model: 'mock-slow' });
    await installNeteaseMock(page, {
      '19723756': { name: '夜色留声', tracks: rawFromDemo() },
    });
    await submitPlaylist(page, 'https://music.163.com/playlist?id=19723756');
    await expect(page.locator('.run-panel__title')).toContainText('正在读你的歌单');
    await expect(page.locator('.run-panel__stop')).toBeVisible();
    await page.waitForTimeout(500);
    await page.locator('.run-panel__stop').click();
    await expect(page.locator('.run-panel')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '生成报告', exact: true })).toBeVisible();
    await expect(page.locator('.toast')).toContainText('已停止这次解读');
    const saved = await page.evaluate(() => localStorage.getItem('earscope.report.v1'));
    expect(saved).toBeNull();
  });

  test('theme toggle persists and the desktop layout remains contained', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await seedLLM(page);
    await expect(page.locator('.source-tab').nth(1)).toBeVisible();
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(width).toBeLessThanOrEqual(1);
    await expect(page.locator('.hero__title')).toHaveText('大音希声');

    await page.locator('.topbar button[aria-label="切换到夜幕模式"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('.source-tab').nth(1).click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '选择 TXT 并生成' }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: '桌面测试.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(txtFor(rawFromDemo())),
    });
    await waitForReport(page);
    const reportWidth = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(reportWidth).toBeLessThanOrEqual(1);
    await expect(page.locator('.report-dock')).toBeVisible();
    await context.close();
  });

  test('automated WCAG A/AA + best-practice scan finds no violations on home, settings or report', async ({
    page,
  }) => {
    const analyze = async () => {
      const result = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      return result.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.map((node) => node.target.join(' ')),
      }));
    };
    await seedLLM(page);
    await page.evaluate(() => document.fonts.ready);
    expect(await analyze()).toEqual([]);
    await page.locator('.topbar__settings').click();
    await expect(page.locator('.settings-sheet')).toBeVisible();
    await page.waitForTimeout(350);
    expect(await analyze()).toEqual([]);
    await page.getByRole('button', { name: '完成' }).click();
    await page.locator('.source-tab').nth(1).click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '选择 TXT 并生成' }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: '无障碍检查.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(txtFor(rawFromDemo())),
    });
    await waitForReport(page);
    await page.evaluate(() => document.fonts.ready);
    // Let the 460ms page fade finish before measuring contrast.
    await page.waitForTimeout(650);
    expect(await analyze()).toEqual([]);
  });
});
