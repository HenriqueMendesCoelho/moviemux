import {
  COLLECTION_SHARE_HEADER,
  collectionAdmissionBodyless,
  collectionAdmissionOperation,
  collectionAdmissionShared,
  collectionShareNotFound,
  invalidCollectionAdmission,
  validCollectionShareToken,
} from '../utils/collection-admission';
import {
  entryDescriptionOperation,
  invalidEntryDescription,
} from '../utils/collection-entry-description';
import {
  collectionArchiveOperation,
  archiveBody,
  invalidArchive,
} from '../utils/collection-archive';
import {
  adminCatalogEditOperation,
  adminCatalogEditBody,
  invalidCatalogEdit,
} from '../utils/admin-catalog-edit';
import { ownRatingRecoveryOperation, invalidRatingRecovery } from '../utils/own-rating-recovery';
import { collectionStatisticsOperation, invalidStatistics } from '../utils/collection-statistics';
import {
  preferenceOperation,
  preferenceBody,
  invalidPreference,
} from '../utils/collection-preference';
import { defineEventHandler, createError, setResponseStatus, useRuntimeConfig } from 'nuxt/server';
import { legacyFilmHandoffMode } from '../../core/legacy-film-handoff';
import { invalidLegacyFilmLink, legacyFilmResolverPath } from '../utils/legacy-film-resolver';
import { isActiveSession } from '../utils/session';
import type { H3Event } from 'h3';
import { protectedBody, turnstileAction } from '../utils/turnstile';
import { revokeSession } from '../utils/session-registry';
import { boundedBody } from '../utils/body';
import { collectionContractPath } from '../utils/collection-contract-path';
import {
  reviewOperation,
  ownReviewOperation,
  participationOperation,
} from '../utils/collection-round-reviews';
import { collectionLibraryOperation, invalidLibrary } from '../utils/collection-library';
import {
  collectionIntegrationOperation,
  invalidDiscordBackfill,
  invalidDiscordPresentation,
  invalidCollectionIntegration,
} from '../utils/collection-integrations';
import {
  ensureRepeatedRoundReadBodyless,
  invalidRepeatedRoundRequest,
  REPEATED_ROUND_BODY_LIMIT,
  repeatedRoundOperation,
} from '../utils/repeated-round-contract';
import {
  invalidNameSettings,
  RANKING_NAME_BODY_LIMIT,
  rankingNameOperation,
} from '../utils/ranking-name-contract';
import {
  invalidVisibilitySettings,
  RANKING_VISIBILITY_BODY_LIMIT,
  rankingVisibilityOperation,
} from '../utils/ranking-visibility-contract';
import {
  invalidRatingCopy,
  rankingRatingCopyOperation,
  ratingCopyBodyLimit,
} from '../utils/ranking-rating-copy';
import {
  ENTRY_REMOVAL_BODY_LIMIT,
  entryRemovalOperation,
  invalidEntryRemoval,
} from '../utils/ranking-entry-recovery';
import {
  recoveryDirectoryOperation,
  RESTORE_CURRENT_BODY_LIMIT,
} from '../utils/ranking-recovery-directory';
import {
  invalidMemberRoster,
  memberRosterOperation,
  MEMBER_ROSTER_BODY_LIMIT,
} from '../utils/ranking-member-roster';
import {
  CATALOG_PICKER_BODY_LIMIT,
  catalogPickerOperation,
  invalidCatalogPicker,
  malformedCatalogPickerOperation,
} from '../utils/ranking-catalog-picker';
import {
  invalidManualCatalog,
  manualCatalogCreateBody,
  manualCatalogOperation,
} from '../utils/manual-catalog';
import { MANUAL_CATALOG_BODY_LIMIT } from '../../modules/movie/utils/manualCatalogContract';
import {
  invalidRegistration,
  REGISTRATION_BODY_LIMIT,
  registrationOperation,
  registrationBodyless,
  registrationQuery,
  registrationRequestBody,
} from '../utils/registration-contract';
import { rankingRequestBody } from '../utils/ranking-requests';
import { rankingTmdbOperation } from '../utils/ranking-tmdb-contract';
import {
  allowedApiPath,
  assertRankingReadQuery,
  assertRankingReadIntent,
  isRankingJoin,
  isRankingLeave,
  upstreamRequest,
} from '../utils/upstream';
import { readActiveSession } from '../utils/session';
export default defineEventHandler(async (event) => {
  const path = event.url.pathname.slice(4);
  const method = event.req.method;
  const logical = collectionContractPath(path);
  const admission = collectionAdmissionOperation(logical, method);
  const preference = preferenceOperation(path, method);
  const leave = isRankingLeave(path, method);
  const library = collectionLibraryOperation(logical, method);
  const statistics = collectionStatisticsOperation(logical, method);
  const recoveryRating = ownRatingRecoveryOperation(logical, method);
  const adminEdit = adminCatalogEditOperation(path, method);
  const archive = collectionArchiveOperation(logical, method);
  const description = entryDescriptionOperation(logical, method);
  const review =
    reviewOperation(logical, method) ||
    ownReviewOperation(logical, method) ||
    participationOperation(logical, method);
  const catalogPicker = catalogPickerOperation(logical, method);
  const manualCatalog = manualCatalogOperation(path, method);
  const registration = registrationOperation(path, method);
  const integration = collectionIntegrationOperation(logical, method);
  if (catalogPicker === 'attach' || rankingTmdbOperation(logical, method) === 'import') {
    event.res.headers.set('cache-control', 'no-store, private');
    event.res.headers.set('referrer-policy', 'no-referrer');
  }
  if (
    integration === 'backfill-preview' ||
    integration === 'backfill-submit' ||
    integration === 'presentation-read' ||
    integration === 'presentation-write'
  ) {
    event.res.headers.set('cache-control', 'no-store, private');
    event.res.headers.set('referrer-policy', 'no-referrer');
  }
  // Nitro's portable event also proxies its underlying H3 node context.
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const rawUrl = native?.req.originalUrl ?? native?.req.url;
  if (!allowedApiPath(path, method)) {
    // Exact recognized command shape only; malformed IDs are rejected locally
    // after authentication and never widen the upstream allowlist.
    const malformed = malformedCatalogPickerOperation(logical, method);
    if (malformed && (rawUrl === undefined || rawUrl.split('?', 1)[0] === `/api${path}`)) {
      await readActiveSession(event);
      invalidCatalogPicker(malformed);
    }
    throw createError({ status: 404, message: 'API route not available' });
  }
  if (legacyFilmResolverPath(path, method)) {
    event.res.headers.set('referrer-policy', 'no-referrer');
    if (
      legacyFilmHandoffMode(useRuntimeConfig().public.legacyFilmHandoffEnabled) !== 'on' ||
      rawUrl !== `/api${path}` ||
      event.url.search ||
      event.req.headers.has('purpose') ||
      event.req.headers.has('sec-purpose') ||
      event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null
    )
      invalidLegacyFilmLink();
    try {
      const session = await readActiveSession(event);
      const result = await upstreamRequest(path, {
        method: 'GET',
        token: session.secure.accessToken,
      });
      if (!isActiveSession(session)) invalidLegacyFilmLink();
      return result.data;
    } catch {
      return invalidLegacyFilmLink();
    }
  }
  const isPublic = path.startsWith('/public/');
  const repeated = repeatedRoundOperation(logical, method);
  const name = rankingNameOperation(logical, method);
  const visibility = rankingVisibilityOperation(logical, method);
  const copy = rankingRatingCopyOperation(logical, method);
  const removal = entryRemovalOperation(logical, method);
  const recovery = recoveryDirectoryOperation(logical, method);
  const roster = memberRosterOperation(logical, method);
  const recoveryRead = removal?.kind === 'preview' || recovery?.kind === 'list';
  if (
    (admission ||
      preference ||
      leave ||
      review ||
      library ||
      statistics ||
      recoveryRating ||
      adminEdit ||
      archive ||
      name ||
      visibility ||
      copy ||
      removal ||
      recovery ||
      roster ||
      catalogPicker ||
      manualCatalog ||
      registration ||
      integration) &&
    rawUrl !== undefined &&
    rawUrl.split('?', 1)[0] !== `/api${path}`
  )
    throw createError({ status: 404, message: 'API route not available' });
  const session = isPublic ? undefined : await readActiveSession(event);
  let shareToken: string | undefined;
  if (admission && collectionAdmissionShared(admission)) {
    const presented = event.req.headers.get(COLLECTION_SHARE_HEADER);
    if (!validCollectionShareToken(presented)) collectionShareNotFound();
    shareToken = presented;
    event.res.headers.set('referrer-policy', 'no-referrer');
    event.res.headers.set('cache-control', 'no-store, private');
  }
  const querySource =
    admission ||
    preference ||
    leave ||
    review ||
    library ||
    statistics ||
    recoveryRating ||
    adminEdit ||
    archive ||
    name ||
    visibility ||
    copy ||
    removal ||
    recovery ||
    roster ||
    catalogPicker ||
    manualCatalog ||
    registration ||
    integration
      ? (rawUrl ?? event.url.href)
      : event.url.href;
  const queryAt = querySource.indexOf('?');
  const rawQuery = queryAt >= 0 ? querySource.slice(queryAt + 1) : undefined;
  if (admission && (queryAt >= 0 || event.url.searchParams.size)) invalidCollectionAdmission();
  if (preference && (queryAt >= 0 || event.url.searchParams.size)) invalidPreference();
  if (manualCatalog && (queryAt >= 0 || event.url.searchParams.size)) invalidManualCatalog();
  if (registration)
    registrationQuery(
      registration,
      queryAt >= 0
        ? rawQuery
        : event.url.searchParams.size
          ? event.url.searchParams.toString()
          : undefined,
    );
  if (registration && registrationBodyless(registration)) {
    if (
      event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0')
    )
      invalidRegistration();
    // Nitro supplies a stream even for a legitimate empty POST. Inspect actual
    // bytes, not stream presence; any byte is outside the bodyless contract.
    try {
      await boundedBody(event, 0, true);
    } catch {
      invalidRegistration();
    }
  }
  if (
    (library || review) &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null)
  )
    invalidLibrary();
  if (
    statistics &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null)
  )
    invalidStatistics();
  if (recoveryRating && (queryAt >= 0 || event.url.searchParams.size)) invalidRatingRecovery();
  if (recoveryRating) {
    if (
      event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0')
    )
      invalidRatingRecovery();
    try {
      await boundedBody(event, 0, true);
    } catch {
      invalidRatingRecovery();
    }
  }
  if (
    adminEdit &&
    method === 'GET' &&
    (event.req.body != null ||
      event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0'))
  )
    invalidCatalogEdit();
  assertRankingReadQuery(path, method, event.url.searchParams, queryAt >= 0, rawQuery);
  assertRankingReadIntent(path, method, event.req.headers);
  if (
    manualCatalog === 'proof' &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null)
  )
    invalidManualCatalog();
  if (
    roster === 'list' &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null)
  )
    invalidMemberRoster(roster);
  if (
    recoveryRead &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null)
  )
    invalidEntryRemoval();
  if (
    name === 'read' &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null)
  )
    invalidNameSettings();
  if (
    visibility === 'read' &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') &&
        event.req.headers.get('content-length') !== '0') ||
      event.req.body != null)
  )
    invalidVisibilitySettings();
  if (repeated)
    ensureRepeatedRoundReadBodyless(
      repeated,
      event.req.headers.get('content-length'),
      event.req.headers.get('transfer-encoding'),
    );
  if (leave) {
    try {
      await boundedBody(event, 0, true);
    } catch {
      throw createError({ status: 400, message: 'Bodyless request required' });
    }
  }
  const contentType =
    (admission && collectionAdmissionBodyless(admission)) ||
    repeated === 'read-settings' ||
    name === 'read' ||
    visibility === 'read' ||
    recoveryRead ||
    roster === 'list' ||
    manualCatalog === 'proof' ||
    (registration && registrationBodyless(registration)) ||
    isRankingJoin(path, method) ||
    recoveryRating ||
    leave
      ? undefined
      : event.req.headers.get('content-type')?.split(';')[0];
  if (
    !name &&
    !visibility &&
    !copy &&
    !removal &&
    !recovery &&
    !roster &&
    !catalogPicker &&
    !manualCatalog &&
    !['GET', 'HEAD'].includes(method) &&
    contentType &&
    !['application/json', 'application/x-www-form-urlencoded'].includes(contentType)
  )
    throw createError({ status: 415, message: 'Unsupported request type' });
  let body: string | undefined;
  if (admission) {
    const empty = collectionAdmissionBodyless(admission);
    if (
      empty &&
      (event.req.headers.has('transfer-encoding') ||
        (event.req.headers.has('content-length') &&
          event.req.headers.get('content-length') !== '0'))
    )
      invalidCollectionAdmission();
    try {
      body = await boundedBody(event, empty ? 0 : 1024, true);
    } catch {
      invalidCollectionAdmission();
    }
  } else if (preference) {
    try {
      body = await boundedBody(event, preference === 'PUT' ? 512 : 0, true);
    } catch {
      invalidPreference();
    }
    body = preferenceBody(preference, body, contentType);
  } else if (archive) {
    try {
      body = archiveBody(await boundedBody(event, 128, true), contentType);
    } catch {
      invalidArchive();
    }
  } else if (adminEdit && method === 'PUT') {
    try {
      body = adminCatalogEditBody(await boundedBody(event, 32 * 1024, true), contentType);
    } catch {
      invalidCatalogEdit();
    }
  } else if (leave || recoveryRating) {
    body = undefined;
  } else if (integration) {
    if (
      integration === 'presentation-read' &&
      (event.req.headers.has('transfer-encoding') ||
        (event.req.headers.has('content-length') &&
          event.req.headers.get('content-length') !== '0'))
    )
      invalidDiscordPresentation();
    try {
      body = await boundedBody(
        event,
        integration === 'configure'
          ? 512
          : integration === 'presentation-write'
            ? 1024
            : integration === 'backfill-submit'
              ? 4096
              : 0,
        true,
      );
    } catch {
      if (integration === 'backfill-preview' || integration === 'backfill-submit')
        invalidDiscordBackfill();
      if (integration === 'presentation-read' || integration === 'presentation-write')
        invalidDiscordPresentation();
      invalidCollectionIntegration();
    }
  } else if (registration && registrationBodyless(registration)) {
    body = undefined;
  } else if (registration && registration !== 'signup') {
    try {
      body = await boundedBody(event, REGISTRATION_BODY_LIMIT, true);
    } catch {
      invalidRegistration();
    }
    body = registrationRequestBody(registration, body, contentType);
  } else if (manualCatalog === 'create') {
    try {
      body = await boundedBody(event, MANUAL_CATALOG_BODY_LIMIT, true);
    } catch {
      invalidManualCatalog();
    }
    body = manualCatalogCreateBody(body, contentType);
  } else if (description) {
    try {
      body = await boundedBody(event, 8192, true);
    } catch {
      invalidEntryDescription();
    }
  } else if (catalogPicker) {
    try {
      body = await boundedBody(event, CATALOG_PICKER_BODY_LIMIT, true);
    } catch {
      invalidCatalogPicker(catalogPicker);
    }
  } else if (roster === 'replace') {
    try {
      body = await boundedBody(event, MEMBER_ROSTER_BODY_LIMIT, true);
    } catch {
      invalidMemberRoster(roster);
    }
  } else if (removal?.kind === 'remove' || recovery?.kind === 'restore') {
    try {
      body = await boundedBody(
        event,
        removal ? ENTRY_REMOVAL_BODY_LIMIT : RESTORE_CURRENT_BODY_LIMIT,
        true,
      );
    } catch {
      invalidEntryRemoval();
    }
  } else if (copy) {
    try {
      body = await boundedBody(event, ratingCopyBodyLimit(copy), true);
    } catch {
      invalidRatingCopy();
    }
  } else if (name === 'write') {
    try {
      body = await boundedBody(event, RANKING_NAME_BODY_LIMIT, true);
    } catch {
      invalidNameSettings();
    }
  } else if (visibility === 'write') {
    try {
      body = await boundedBody(event, RANKING_VISIBILITY_BODY_LIMIT, true);
    } catch {
      invalidVisibilitySettings();
    }
  } else if (repeated && repeated !== 'read-settings') {
    try {
      body = await boundedBody(event, REPEATED_ROUND_BODY_LIMIT, true);
    } catch {
      invalidRepeatedRoundRequest(repeated);
    }
  } else if (!['GET', 'HEAD'].includes(method)) body = await boundedBody(event);
  body = rankingRequestBody(path, method, body, contentType);
  const action = turnstileAction(path, method);
  if (action) body = await protectedBody(body, contentType, action);
  try {
    const result = await upstreamRequest(path + event.url.search, {
      method,
      body: body || undefined,
      contentType,
      token: session?.secure.accessToken,
      ...(shareToken ? { shareToken } : {}),
    });
    if (
      (admission ||
        preference ||
        leave ||
        name ||
        review ||
        library ||
        statistics ||
        recoveryRating ||
        adminEdit ||
        archive ||
        integration ||
        registration?.startsWith('admin-')) &&
      !isActiveSession(session)
    )
      throw createError({ status: 401, message: 'Session expired' });
    setResponseStatus(event, result.status);
    if (result.rawJson !== undefined) {
      event.res.headers.set('content-type', 'application/json; charset=utf-8');
      return result.rawJson;
    }
    if ((registration === 'waitlist' || admission) && result.status === 202) return '';
    return result.status === 204 ? null : result.data;
  } catch (error) {
    // A late401 must not delete a newer login's cookie. Revoke only this request's generation.
    if (session && typeof error === 'object' && error && 'status' in error && error.status === 401)
      revokeSession(session.user.generation, session.user.expiresAt);
    throw error;
  }
});
