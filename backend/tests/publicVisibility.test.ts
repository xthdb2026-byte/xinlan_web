import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { closeDb } from './helpers';

/**
 * 公开接口不得暴露未发布内容：
 * 新闻（draft/published）、方案（active/inactive）、职位（open/closed）
 */

const stamp = Date.now();
const publishedSlug = `pub-${stamp}`;
const draftSlug = `draft-${stamp}`;
const activeSolutionSlug = `sol-active-${stamp}`;
const inactiveSolutionSlug = `sol-inactive-${stamp}`;
let closedJobId = 0;

async function cleanup() {
  await prisma.news.deleteMany();
  await prisma.solution.deleteMany();
  await prisma.job.deleteMany();
}

describe('公开接口发布状态校验', () => {
  beforeAll(async () => {
    await cleanup();
    await prisma.news.create({
      data: { title: '已发布新闻', slug: publishedSlug, summary: '摘要', content: '正文', status: 'published' },
    });
    await prisma.news.create({
      data: { title: '草稿新闻', slug: draftSlug, summary: '摘要', content: '正文', status: 'draft' },
    });
    await prisma.solution.create({
      data: { title: '上线方案', slug: activeSolutionSlug, industry: '政务', content: '正文', status: 'active' },
    });
    await prisma.solution.create({
      data: { title: '下线方案', slug: inactiveSolutionSlug, industry: '政务', content: '正文', status: 'inactive' },
    });
    await prisma.job.create({
      data: { title: '开放职位', department: '研发', location: '长沙', description: '描述', requirements: '要求', status: 'open' },
    });
    const closed = await prisma.job.create({
      data: { title: '关闭职位', department: '研发', location: '长沙', description: '描述', requirements: '要求', status: 'closed' },
    });
    closedJobId = closed.id;
  });

  afterAll(async () => {
    await cleanup();
    await closeDb();
  });

  it('新闻列表只返回已发布内容，忽略客户端 status 参数', async () => {
    const normal = await request(app).get('/api/news');
    expect(normal.status).toBe(200);
    const slugs = normal.body.data.items.map((i: { slug: string }) => i.slug);
    expect(slugs).toContain(publishedSlug);
    expect(slugs).not.toContain(draftSlug);

    // 显式尝试读取草稿也不会生效
    const spoofed = await request(app).get('/api/news?status=draft');
    expect(spoofed.status).toBe(200);
    const spoofedSlugs = spoofed.body.data.items.map((i: { slug: string }) => i.slug);
    expect(spoofedSlugs).toContain(publishedSlug);
    expect(spoofedSlugs).not.toContain(draftSlug);
  });

  it('新闻详情对草稿返回 404，已发布正常返回', async () => {
    const draft = await request(app).get(`/api/news/${draftSlug}`);
    expect(draft.status).toBe(404);

    const published = await request(app).get(`/api/news/${publishedSlug}`);
    expect(published.status).toBe(200);
    expect(published.body.data.slug).toBe(publishedSlug);
  });

  it('方案列表只返回 active，下线方案详情 404', async () => {
    const list = await request(app).get('/api/solutions');
    expect(list.status).toBe(200);
    const slugs = list.body.data.map((i: { slug: string }) => i.slug);
    expect(slugs).toContain(activeSolutionSlug);
    expect(slugs).not.toContain(inactiveSolutionSlug);

    const inactive = await request(app).get(`/api/solutions/${inactiveSolutionSlug}`);
    expect(inactive.status).toBe(404);
  });

  it('职位列表只返回 open，关闭职位详情 404', async () => {
    const list = await request(app).get('/api/jobs');
    expect(list.status).toBe(200);
    const titles = list.body.data.map((i: { title: string }) => i.title);
    expect(titles).toContain('开放职位');
    expect(titles).not.toContain('关闭职位');

    const closed = await request(app).get(`/api/jobs/${closedJobId}`);
    expect(closed.status).toBe(404);
  });
});
