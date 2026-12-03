import fs from "node:fs";
import path from "node:path";
import type {
  CatalogPricingPlan,
  CatalogTag,
  CatalogTool,
  CatalogToolDetail,
  CatalogToolFeature,
} from "@/lib/catalog-api";
import { CURATED_CATEGORIES } from "@/lib/curated-tools";

interface EnrichedDetailRow {
  name: string;
  slug: string;
  website_url?: string;
  tagline?: string;
  description?: string;
  primary_category_slug?: string;
  tag_slugs?: string[];
  pricing_model?: CatalogTool["pricing_model"];
  pricing_plans?: Array<{
    name?: string;
    description?: string;
    amount_minor?: number | null;
    currency?: string | null;
    billing_interval?: CatalogPricingPlan["billing_interval"];
    is_free?: boolean;
  }>;
  features?: string[];
}

interface LocalEnrichedIndex {
  mtimeMs: number;
  bySlug: Map<string, CatalogToolDetail>;
  tagsBySlug: Map<string, CatalogTag>;
  toolsByTagSlug: Map<string, CatalogTool[]>;
}

let cachedIndex: LocalEnrichedIndex | null = null;

function formatTagName(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function loadEnrichedIndex(): LocalEnrichedIndex {
  const candidates = [
    path.resolve(process.cwd(), "..", "data", "enriched.jsonl"),
    path.resolve(process.cwd(), "data", "enriched.jsonl"),
    path.resolve(process.cwd(), "..", "data", "enriched_sample.jsonl"),
  ];

  let resolvedPath: string | null = null;
  let mtimeMs = 0;
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      resolvedPath = candidate;
      mtimeMs = fs.statSync(candidate).mtimeMs;
      break;
    }
  }

  if (cachedIndex && cachedIndex.mtimeMs === mtimeMs) {
    return cachedIndex;
  }

  const bySlug = new Map<string, CatalogToolDetail>();
  const tagsBySlug = new Map<string, CatalogTag>();
  const toolsByTagSlug = new Map<string, CatalogTool[]>();

  if (resolvedPath) {
    const lines = fs.readFileSync(resolvedPath, "utf-8").split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line) as EnrichedDetailRow;
        if (!row.slug || !row.name) continue;
        const normalizedSlug = row.slug.toLowerCase().trim();
        if (bySlug.has(normalizedSlug)) continue;

        const catSlug = (row.primary_category_slug || "ai").toLowerCase().trim();
        const category = CURATED_CATEGORIES[catSlug] ?? {
          id: `cat-${catSlug}`,
          name: formatTagName(catSlug),
          slug: catSlug,
          description: null,
          seo_title: null,
          seo_description: null,
          is_active: true,
        };

        const tags: CatalogTag[] = (Array.isArray(row.tag_slugs) ? row.tag_slugs : [])
          .map((raw) => raw.toLowerCase().trim())
          .filter(Boolean)
          .map((tagSlug) => {
            let tag = tagsBySlug.get(tagSlug);
            if (!tag) {
              tag = {
                id: `tag-${tagSlug}`,
                name: formatTagName(tagSlug),
                slug: tagSlug,
              };
              tagsBySlug.set(tagSlug, tag);
            }
            return tag;
          });

        const pricingPlans: CatalogPricingPlan[] = (
          Array.isArray(row.pricing_plans) ? row.pricing_plans : []
        ).map((plan, idx) => ({
          id: `seed-${normalizedSlug}-plan-${idx}`,
          name: plan.name || (plan.is_free ? "Free" : "Paid"),
          description: plan.description ?? null,
          amount_minor: plan.amount_minor ?? null,
          currency: plan.currency ?? "USD",
          billing_interval: plan.billing_interval ?? "unknown",
          is_free: Boolean(plan.is_free),
          pricing_url: null,
          source_url: null,
          limitations: {},
          last_verified_at: null,
        }));

        const features: CatalogToolFeature[] = (
          Array.isArray(row.features) ? row.features : []
        ).map((featName, idx) => ({
          feature: {
            id: `seed-${normalizedSlug}-feat-${idx}`,
            name: featName,
            slug: featName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
            description: null,
          },
          support_level: "yes",
          evidence_url: null,
          notes: null,
        }));

        const detail: CatalogToolDetail = {
          id: `seed-${normalizedSlug}`,
          name: row.name,
          slug: row.slug,
          tagline: row.tagline ?? null,
          description: row.description ?? null,
          website_url: row.website_url || "",
          primary_category_id: category.id,
          primary_category: category,
          categories: [category],
          tags,
          pricing_model: row.pricing_model || "unknown",
          pricing_plans: pricingPlans,
          features,
          is_verified: false,
          is_sponsored: false,
          launched_at: null,
          updated_at: new Date(mtimeMs || Date.now()).toISOString(),
        };

        bySlug.set(normalizedSlug, detail);

        for (const tag of tags) {
          const list = toolsByTagSlug.get(tag.slug) ?? [];
          list.push(detail);
          toolsByTagSlug.set(tag.slug, list);
        }
      } catch {
        // Ignore malformed JSONL lines
      }
    }
  }

  cachedIndex = { mtimeMs, bySlug, tagsBySlug, toolsByTagSlug };
  return cachedIndex;
}

export function findLocalEnrichedToolDetail(slug: string): CatalogToolDetail | null {
  return loadEnrichedIndex().bySlug.get(slug.toLowerCase().trim()) ?? null;
}

export function findLocalEnrichedTag(slug: string): CatalogTag | null {
  return loadEnrichedIndex().tagsBySlug.get(slug.toLowerCase().trim()) ?? null;
}

export function findLocalEnrichedToolsByTag(slug: string): CatalogTool[] {
  return loadEnrichedIndex().toolsByTagSlug.get(slug.toLowerCase().trim()) ?? [];
}
