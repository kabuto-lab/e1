import { serverFetchArticles, serverFetchModels, serverFetchModelsWithTotal, serverFetchPromotedModels } from '@/lib/api-server';
import type { CatalogCardModel } from '@/components/CatalogModelCard';
import type { ArticleCard } from '@/lib/api-client';
import type { CatalogCity } from '@/lib/cities';

export interface CatalogRouteData {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
  initialPromoted?: CatalogCardModel[];
  initialFresh?: CatalogCardModel[];
  initialJournal?: ArticleCard[];
}

/**
 * SSR-данные для страниц с каталогом: главная `/` и «Все анкеты» `/catalog`
 * (одинаковый набор — обе показывают ModelsCatalogView).
 */
export async function fetchCatalogRouteData(city: CatalogCity): Promise<CatalogRouteData> {
  const cityQuery = `city=${encodeURIComponent(city)}`;
  const freshAfter = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const promoted = await serverFetchPromotedModels(`${cityQuery}&limit=24`);
  const excludeIds = promoted.map((p) => p.id).filter(Boolean);
  const [catalog, totalOnly, fresh, journal] = await Promise.all([
    // Первая страница без продвигаемых (они уже в полосе «Топ анкеты»)…
    serverFetchModelsWithTotal(
      `orderBy=rating&order=desc&limit=20&${cityQuery}${excludeIds.length > 0 ? `&excludeIds=${encodeURIComponent(excludeIds.join(','))}` : ''}`,
    ),
    // …но общий счётчик — без исключений: клиентская пагинация не передаёт excludeIds,
    // и X-Total-Count обязан совпадать с выдачей, иначе «после последней страницы
    // появлялась ещё одна».
    serverFetchModelsWithTotal(`limit=1&${cityQuery}`),
    serverFetchModels(`${cityQuery}&createdAfter=${encodeURIComponent(freshAfter)}&orderBy=createdAt&order=desc&limit=12`),
    serverFetchArticles(),
  ]);

  return {
    initialModels: catalog?.items as CatalogCardModel[] | undefined,
    initialTotal: totalOnly?.total ?? catalog?.total ?? 0,
    initialCity: city,
    initialPromoted: promoted as unknown as CatalogCardModel[],
    initialFresh: fresh as unknown as CatalogCardModel[],
    initialJournal: journal as unknown as ArticleCard[],
  };
}
