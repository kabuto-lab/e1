/** Agency attribution and review visibility are shared by both profile layouts. */
export const AGENCY_REVIEW_SIGNATURE = 'MyMuse · от агентства';
const AGENCY_REVIEW_SUFFIX = ` · ${AGENCY_REVIEW_SIGNATURE}`;
const STAFF_ROLES = new Set(['admin', 'moderator', 'manager', 'employee']);

export interface CatalogReview {
  id: string;
  rating: number;
  comment?: string | null;
  characteristics?: string[];
  isVerified?: boolean;
  isAgent?: boolean;
  clientLabel?: string;
  createdAt: string;
  moderationStatus?: 'pending' | 'approved' | 'rejected' | null;
}

export interface ReviewCatalog {
  averageRating: string;
  totalReviews: number;
  reviews: CatalogReview[];
  canManageAgencyReviews?: boolean;
}

export function stripAgencySuffix(label: string | undefined): string {
  let value = (label ?? '').trim();
  while (value.toLowerCase().endsWith(AGENCY_REVIEW_SUFFIX.toLowerCase())) {
    value = value.slice(0, -AGENCY_REVIEW_SUFFIX.length).trim();
  }
  if (value.replace(/^[·\s]+/u, '').toLowerCase() === AGENCY_REVIEW_SIGNATURE.toLowerCase()) return '';
  return value;
}

export function isConfirmedBookingReview(review: Pick<CatalogReview, 'isVerified' | 'isAgent'>): boolean {
  return review.isVerified === true && review.isAgent !== true;
}

/** A role alone does not enable editing: the server must confirm this profile's scope. */
export async function loadProfileReviewCatalog(
  modelId: string,
  viewerRole: string | null,
  client: {
    getStaffModelReviews(modelId: string, limit: number): Promise<ReviewCatalog | null>;
    getPublicModelReviews(modelId: string, limit: number): Promise<ReviewCatalog>;
  },
): Promise<ReviewCatalog> {
  if (viewerRole && STAFF_ROLES.has(viewerRole)) {
    const staff = await client.getStaffModelReviews(modelId, 50);
    if (staff?.canManageAgencyReviews === true) return staff;
  }
  const publicReviews = await client.getPublicModelReviews(modelId, 50);
  return { ...publicReviews, canManageAgencyReviews: false };
}
