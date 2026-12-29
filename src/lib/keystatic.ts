import { parse } from 'yaml';
import {
  giftOccasions,
  giftProducts,
  giftRecipients,
  giftScenes,
  giftTierLabels,
  type GiftProduct,
} from '../data/content';

type ContentRecord = Record<string, unknown>;
const productFiles = import.meta.glob('../../content/products/*.yaml', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const occasionFiles = import.meta.glob('../../content/occasions/*.yaml', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const recipientFiles = import.meta.glob('../../content/recipients/*.yaml', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

const readRecords = (files: Record<string, string>) => Object.entries(files).map(([path, raw]) => ({
  slug: path.split('/').pop()?.replace(/\.yaml$/, '') ?? '',
  data: parse(raw) as ContentRecord,
}));

const asList = (value: unknown) => Array.isArray(value) ? value.map(String) : [];

/**
 * Keystatic 侧可覆盖的可选 SEO 字段。
 *
 * 2026-10-28：这两个字段一直存在于 `content/occasions/*.yaml` 与
 * `content/recipients/*.yaml` 里，但类型上完全没声明，所以模板取不到、
 * TypeScript 也不报错（因为压根没读）。现在显式声明，让「有文案但没接线」
 * 这类问题在类型层就暴露出来。
 */
type SeoOverrides = {
  seoTitle?: string;
  seoDescription?: string;
  /**
   * 2026-12-29：`body` 与 `faq` 此前同样「写了没接线」——
   * 12 个场景页（recipients / occasions）的 YAML 里有 body 一句话，
   * 模板却只渲染 intro + 商品网格，导致这些页去重后独有内容不足 4%，
   * 百度判定为低质重复页而不予索引。现在读进来，模板渲染成正文 + FAQ。
   */
  body?: string;
  faq?: { q: string; a: string }[];
  /**
   * 2026-12-29：`recommendedGiftSlugs` 同样一直是「写了没接线」——
   * 模板不读它，改用 getGiftsForScene() 把 26 件商品全铺到 12 个场景页上，
   * 于是每个场景页 = 一张商品列表，去重后独有内容不足 4%（实测 1.4%），
   * 属百度眼中的重复薄页。现在按推荐位优先出 4–6 件，其余收进「看全部」。
   */
  recommended?: string[];
};

const asBody = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

const asFaq = (value: unknown): { q: string; a: string }[] =>
  Array.isArray(value)
    ? value
        .map((item) => {
          const row = (item ?? {}) as Record<string, unknown>;
          return { q: String(row.q ?? '').trim(), a: String(row.a ?? '').trim() };
        })
        .filter((item) => item.q && item.a)
    : [];

export type GiftCatalog = {
  products: GiftProduct[];
  occasions: (typeof giftOccasions[number] & SeoOverrides)[];
  recipients: (typeof giftRecipients[number] & SeoOverrides)[];
  scenes: typeof giftScenes;
  tiers: typeof giftTierLabels;
};

/**
 * Single content boundary for gift-led pages.
 * Published Keystatic files override the typed seed catalog during the build.
 */
export function getGiftCatalog(): GiftCatalog {
  const products = giftProducts
    .map((fallback) => {
      const record = readRecords(productFiles).find((item) => item.slug === fallback.slug)?.data;
      if (!record || record.published === false) return record ? null : fallback;
      return {
        ...fallback,
        name: String(record.title ?? fallback.name),
        en: String(record.subtitle ?? fallback.en),
        scene: String(record.scene ?? fallback.scene),
        sceneLabel: String(record.occasion ?? fallback.sceneLabel),
        price: String(record.priceRange ?? fallback.price),
        meaning: String(record.meaning ?? fallback.meaning),
        recipient: asList(record.recipients).join('、') || fallback.recipient,
        packaging: String(record.packaging ?? fallback.packaging),
        dispatch: String(record.dispatch ?? fallback.dispatch),
        miniProgramUrl: typeof record.miniProgramUrl === 'string' && record.miniProgramUrl ? record.miniProgramUrl : undefined,
        miniProgramStatus: record.miniProgramStatus === 'ready' ? 'ready' : record.miniProgramStatus === 'unavailable' ? 'unavailable' : 'unconfigured',
        published: true,
      } satisfies GiftProduct;
    })
    .filter((product): product is GiftProduct => product !== null);

  const occasionOverrides = readRecords(occasionFiles);
  const recipientOverrides = readRecords(recipientFiles);
  // 2026-10-28 审计修复：此前只读 title / englishTitle / intro，把 YAML 里已经写好的
  // `seoDescription`（40–50 字）整个丢掉，模板只能拿 20 字的 intro 再拼一句尾巴，
  // 结果 6 个场合页 + 6 个对象页描述全部过短。现补进来，模板按
  // seoDescription → desc → intro 的优先级取用。
  const occasions = giftOccasions.map((fallback) => {
    const record = occasionOverrides.find((item) => item.slug === fallback.slug)?.data;
    return record && record.published !== false ? { ...fallback, title: String(record.title ?? fallback.title), en: String(record.englishTitle ?? fallback.en), intro: String(record.intro ?? fallback.intro), seoDescription: typeof record.seoDescription === 'string' && record.seoDescription ? record.seoDescription : undefined, body: asBody(record.body), faq: asFaq(record.faq), recommended: asList(record.recommendedGiftSlugs) } : fallback;
  });
  const recipients = giftRecipients.map((fallback) => {
    const record = recipientOverrides.find((item) => item.slug === fallback.slug)?.data;
    return record && record.published !== false ? { ...fallback, title: String(record.title ?? fallback.title), en: String(record.englishTitle ?? fallback.en), intro: String(record.intro ?? fallback.intro), seoDescription: typeof record.seoDescription === 'string' && record.seoDescription ? record.seoDescription : undefined, body: asBody(record.body), faq: asFaq(record.faq), recommended: asList(record.recommendedGiftSlugs) } : fallback;
  });

  return { products, occasions, recipients, scenes: giftScenes, tiers: giftTierLabels };
}

export function getGiftBySlug(slug: string) {
  return getGiftCatalog().products.find((product) => product.slug === slug);
}

export function getGiftsForScene(slugs: string[]) {
  return getGiftCatalog().products.filter((product) => slugs.includes(product.scene) || slugs.includes(product.tier));
}
