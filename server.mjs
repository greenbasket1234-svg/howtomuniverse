import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';
import { buildReferenceConnectors } from './lib/referenceConnectors.mjs';
import { classifyNaverConversionType } from './lib/naverConversionTypes.mjs';
import { cloudflareImageConfig, generateCloudflareImage, resolveImageProvider, IMAGE_NOT_CONNECTED_MESSAGE } from './lib/imageAi.mjs';
import { _isPrivateIp, SSRF_BLOCKED_HOSTS, validateSsrfUrl, canAccessAdvertiser, advertiserScopeOf, scopedAdvertiserClause, normalizeAdvertiserIds, validAdvertiserAccountScope, withStaffBasePermissions } from './lib/authHelpers.mjs';
import { campaignRuleDecision } from './lib/automationSchedule.mjs';
import { verifyMetaTargetOwnership, ownershipDeniedMessage } from './lib/metaOwnership.mjs';
import { normalizeMetaAccountIdList, accountIdsOfRow, splitAccountIds, mergeDailyRowsByDate, metaAccountLabel, accountFailureMessage, bareMetaAccountId } from './lib/metaAccounts.mjs';
import { verificationTarget, verifyAccount } from './lib/accountVerify.mjs';
import { SCHEDULE_METRIC_KEYS, scheduleUnitLabel, canToggleUnit, cleanScheduleMetrics, scheduleMetricLine, resolveScheduleResult } from './lib/aiSchedule.mjs';
import { CAMPAIGN_ADS_SUM_SQL, CAMPAIGN_ADS_INFO_SQL, CAMPAIGN_ADS_STATUS_SQL, mergeCampaignAds } from './lib/campaignAds.mjs';
import { CAMPAIGN_LIST_CONCURRENCY, collectCampaignParts, mergeCampaignParts, dedupeCampaignsAcrossAdvertisers, campaignLoadFailure, explainEmptyCampaignAdvertisers } from './lib/campaignList.mjs';
import { buildOffRecommendations, normalizeThresholds, windowsFor, addDays, normalizePerformanceConfig, matchPerformanceRule, performanceRuleDue, automationAllowedFor, automationPlanScope, SIGNAL_LABEL, AI_ACTIONS_CREATIVE_SQL, AI_ACTIONS_CAMPAIGN_SQL, AI_ACTIONS_STATUS_SQL } from './lib/aiActions.mjs';
import { NAVER_BIZMONEY_RUN_TYPE, BIZMONEY_CHECK_MINUTES, parseBizmoneyResponse, bizmoneyTransition, isBizmoneyEmpty, bizmoneyRunRecord, NAVER_BIZMONEY_ACCOUNTS_SQL, NAVER_BIZMONEY_UPSERT_SQL, NAVER_BIZMONEY_ERROR_SQL } from './lib/naverBizmoney.mjs';
import { GOOGLE_BUDGET_MINUTES, GOOGLE_CUSTOMER_QUERY, GOOGLE_BUDGET_QUERY, accountLocalTime, summarizeGoogleBudget, GOOGLE_BUDGET_ACCOUNTS_SQL, GOOGLE_BUDGET_UPSERT_SQL, GOOGLE_BUDGET_ERROR_SQL } from './lib/googleBudget.mjs';
import { normalizeBidTarget, computeBidSuggestion, parsePositionBidEstimate, effectiveKeywordBid, chunk, MAX_TARGETS_PER_ADVERTISER, NAVER_BID_KEYWORDS_SQL, normalizeRankRows, RANK_HISTORY_DAYS } from './lib/naverBidding.mjs';
import { META_LEAD_PERMISSIONS, MAX_LEADS_PER_REQUEST, META_LEADS_DOWNLOAD_ACTION, missingLeadPermissions, normalizeLeadRange, kstToday, leadTimeFilter, normalizeLeadForm, normalizeLead, leadTable, toLeadCsv, safeFileName, portalLeadsMenuOpen, portalLeadsAllowed, PORTAL_LEADS_PLAN_REQUIRED, actId, pageIdsFromAds } from './lib/metaLeads.mjs';
import { GA4_SCOPE, GA4_NOTE, GA4_REFRESH_MS, normalizeGa4PropertyId, ga4MonthRange, ga4ReportBody, parseGa4DailyRows, ga4ErrorMessage } from './lib/ga4.mjs';
import { STORE_ATTRIBUTION_NOTE, ga4CreativeReportBody, parseGa4CreativeRows, storeAttributionRange, aggregateByContent } from './lib/storeAttribution.mjs';
import { normalizeRevenueBasis, monthsBetween, storeRevenueFromGrid, mergeStoreRevenue, KPI_REVENUE_BASIS_LABEL, STORE_REVENUE_CACHE_MS } from './lib/kpiRevenueBasis.mjs';
import { REPORT_SHEET_PUSH_ACTION, REPORT_SHEET_SOURCES, REPORT_SHEET_CHANNELS, SHEET_READ_RANGE, DEFAULT_TAB_PATTERN, isMonth, isSourceKey, normalizeLabel, normalizeTabPattern, tabNameFor, parseSheetLayout, autoValuesFromMetrics, buildReportGrid, planSheetWrites, normalizeEditValue } from './lib/reportSheets.mjs';
import { META_LEADS_SHEET_SYNC_ACTION, SHEET_SYNC_MINUTES, normalizeSheetColumns, sheetHeader, leadSheetRow, a1Range, syncWindow, newLeadsInOrder, serviceAccountFromEnv, serviceAccountJwt, sheetErrorMessage, parseSpreadsheetId, normalizeSheetName, isKstDate, suggestSheetMapping, detectMatchFormats, normalizeMatchFormats, normalizeSheetMapping, matchedSheetRow, formatCreatedAs, cellCreatedKey, nextEmptyRow, trimHeader, SHEET_RETRY_DELAYS_MS, isRetryableSheetStatus, isRepeatableSheetCall } from './lib/metaLeadSheets.mjs';
import { SUBSCRIPTION_REQUEST_ACTION, publicPlan, mergePlanEntitlements, cleanRequestNote, requestView, decisionError } from './lib/subscriptionRequests.mjs';
import { CLICK_GUARD_TRACKER_JS, CLICK_GUARD_RUN_MINUTES, CLICK_GUARD_FEATURE_KEY, CLICK_GUARD_PLAN_REQUIRED, GOOGLE_IP_BLOCK_CHANNELS, normalizeClickGuardSettings, siteSettingsFromRow, normalizeIp, isPrivateOrLocalIp, clientIpFromRequest, parseCollectPayload, isBotUserAgent, findSuspiciousIps, blockCapacity, naverExclusionMap, googleBlockStatus, makeSiteKey, isClickGuardOnlyPlan, clickGuardAllowedFor } from './lib/clickGuard.mjs';
import { KAKAO_MOMENT_API_BASE, KAKAO_AUTH_BASE, KAKAO_API_BASE, KAKAO_MOMENT_DEFAULT_SCOPE, KAKAO_MOMENT_CALLBACK_PATH, KAKAO_REPORT_INTERVAL_MS, KAKAO_ADGROUP_REPORT_BATCH, KAKAO_MAX_ADGROUPS, KAKAO_METRICS_GROUPS, toKakaoDate, splitDateRange, kakaoSyncPlan, parseKakaoReportRows, mergeRows, listContent, kakaoEntityStatus, normalizeKakaoAdAccount, normalizeKakaoAdAccountId, chunkList, buildKakaoAuthorizeUrl, kakaoTokenRequestBody, signKakaoState, verifyKakaoState, momentAccountsFromTokenInfo, kakaoErrorMessage, activeCampaignIds, KAKAO_WRITE_INTERVAL_MS, kakaoCampaignListStatus, kakaoOnOffRequest, KAKAO_MESSAGE_ADS_PATH, KAKAO_CHANNEL_PROFILES_PATH, KAKAO_MESSAGE_PAGE_SIZE, KAKAO_MESSAGE_MIN_DAYS, normalizeKakaoChannelProfiles, normalizeKakaoMessageAd, dedupeMessageAds, summarizeMessageAds, kstDate as kakaoKstDate, KAKAO_MESSAGE_ROW_PREFIX, KAKAO_MESSAGE_REST_PREFIX, kakaoMessageCampaignId, splitMessageCost, assignMessagesToRows, KAKAO_MESSAGE_REPORTS_PATH, buildMessageReportRequests, parseMessageConversions, attachMessageConversions } from './lib/kakaoMoment.mjs';
import XLSX from 'xlsx';
import { NAVER_KEYWORDS_COLLECTED_TODAY_SQL, TODAY_SYNC_MINUTES, TODAY_SYNC_FIRST_HOUR_KST, TODAY_SYNC_LAST_HOUR_KST, isTodaySyncSlot, scheduledSyncTimeoutMs, cooldownRemainingMs } from './lib/todaySync.mjs';
import { createInviteToken, hashInviteToken, looksLikeInviteToken, inviteExpiresAt, inviteState, invitePath, inviteUrl, sessionRevoked, normalizeInviteScope, sendInviteEmail, inviteMailConfigured, MANAGEABLE_STATUSES, INVITE_VALID_DAYS } from './lib/teamInvites.mjs';
import { ONBOARDING_INVITED, ONBOARDING_ACTIVE, normalizeEmail, validateAdvertiserOnboarding, draftAdvertiserName } from './lib/advertiserInvites.mjs';
import { planStaffApprovalScope, cleanRoleIds, advertiserIdForApproval, isReusableRejectedSignup, ROLE_REQUIRED_ERROR, ADVERTISER_REQUIRED_ERROR, PENDING_SIGNUP_FOR_ADVERTISER_MSG } from './lib/signupApproval.mjs';
import { memberCoversAdvertiser, planManagerAssignment, addAdvertiserToScope, validateContactInput } from './lib/advertiserManagers.mjs';
import {
  KAKAO_LOGIN_CALLBACK_PATH, KAKAO_LOGIN_STATE_COOKIE, KAKAO_LOGIN_TICKET_COOKIE, KAKAO_LOGIN_PENDING_COOKIE, KAKAO_LOGIN_PENDING_SECONDS, KAKAO_LOGIN_STATE_SECONDS, KAKAO_LOGIN_TICKET_SECONDS,
  KAKAO_LOGIN_TABLE_SQL, buildKakaoLoginUrl, signKakaoLoginToken, verifyKakaoLoginToken, stateMatchesBrowser, readCookie, kakaoLoginCookie,
} from './lib/kakaoLogin.mjs';
import {
  CONNECTOR_TABLE_SQL, CONNECTOR_MCP_PATH, CONNECTOR_SCOPE, CONNECTOR_CODE_SECONDS, CONNECTOR_ACCESS_SECONDS, CONNECTOR_REFRESH_SECONDS, CONNECTOR_MAX_SECONDS, CONNECTOR_REFRESH_GRACE_SECONDS,
  CONNECTOR_REDIRECT_URIS, CONNECTOR_PAGE_HEADERS, MCP_VERSIONS, newConnectorToken, hashConnectorToken, ownerPasswordTag, tagMatches, connectorMetadata, connectorChallenge, registerConnectorClient,
  checkAuthorizeRequest, authorizeRedirect, sameResource, pkceMatches, connectorLoginPage, handleMcpMessage, runConnectorTool,
} from './lib/claudeConnector.mjs';
import { resolveIdleSeconds, sessionClaims, tokenLifetimeAllowed, canRefreshSession, sessionInfo, INTERNAL_TOKEN_SECONDS } from './lib/sessionPolicy.mjs';
import { MANUAL_ENTRY, planLeadUpdate, planManualLead, rentcarLeadView } from './lib/rentcarLeads.mjs';
import { CHOICES as RENTCAR_CHOICES } from './rentcar/public/catalog.js';
import { BACKLINK_WORKER_MINUTES, BACKLINK_RECHECK_DAYS, MANUAL_PLATFORMS, BACKLINK_SYSTEM, BACKLINK_SCHEMA, normalizeUrl, normalizeJobInput, parseImages, planSchedule, pickAngle, buildArticlePrompt, sanitizeArticleHtml, countTargetLinks, ensureTargetLink, disclosureHtml, fillImagePlaceholders, pageHasTargetLink, wordpressApiBase, summarizePosts } from './lib/backlinks.mjs';
import { ADVERTISER_ACTIVITY_ACTIONS, ADVERTISER_ACTIVITY_SQL, ACTIVITY_LOG_APPEND_ONLY_SQL, ACTIVITY_PAGE_SIZE, parseBeforeId, scopeChangeEntries, subscriptionChanges, describeAdvertiserActivity, userIdsInActivity } from './lib/advertiserActivity.mjs';
import { ASSET_LIBRARY_SCHEMA_SQL, ASSET_FILE_MAX_BYTES, ASSET_BULK_MAX, ASSET_TYPE_LABEL, isAssetId, normalizeAsset, normalizeFolder, contentDisposition, shareRowToJson } from './lib/assetLibrary.mjs';
import { ADVERTISER_APPROVALS_TABLE_SQL, APPROVAL_LIST_LIMIT, APPROVAL_TARGET_LABEL, parseApprovalCreate, parseApprovalDecision, approvalRowToJson } from './lib/advertiserApprovals.mjs';
import { parsePayoutWorkbook, planRateImport } from './lib/settlementRates.mjs';
import { normalizeSubscription, pushPayload, sendPush, generateVapidKeys } from './lib/webPush.mjs';
import { canManageHr, isCompanyStaff, userKeyOf, kstDate as hrKstDate, normalizeExpenseInput, normalizeLeaveInput, normalizeOfficeIps, ipInOffice, plainIp, attendanceFromRow, workedMinutes, expenseFromRow, leaveFromRow, leaveTotals, normalizeAllotmentInput, leavePersonKey, visibleLeaves, normalizeLeaveHideInput, visibleHrLogs, normalizeAttachments, describeHrHistory, HR_HISTORY_ACTIONS, EXPENSE_COMPANIES, EXPENSE_COMPANY_LABEL, EXPENSE_STATUS_LABEL, LEAVE_KIND_LABEL, LEAVE_STATUS_LABEL, ATTENDANCE_STATUS_LABEL } from './lib/hr.mjs';
import { SETTLEMENT_MEDIA, mediaKeyOf, DEFAULT_ALLOWANCE_RULES, TAX_STATUSES, computeSettlement, parseProtelcomTable, parseAdEfficiencyWorkbook, settlementSheets, normalizePartnerRates, normalizeManualItem, validMonth } from './lib/settlement.mjs';
import { sendNaverWorksText, requestAlertText, expenseAlertText, naverWorksConfig } from './lib/naverWorksBot.mjs';
import { HR_IMPORT_MAX, boardPostsToHr, planHrImport } from './lib/hrImport.mjs';
import { REQUEST_KINDS, REQUEST_IMPORT_MAX, normalizeRequestInput, requestFromRow, planRequestApply, planRequestRates, normalizePartnerSetup, boardPostsToRequests, requestExportTable } from './lib/adRequests.mjs';
import { REPORT_CHECK_SCHEMA_SQL, canUseReportChecks, canChooseReportCheckAdvertisers, kstDate, isMonth as isReportCheckMonth, isDate as isReportCheckDate, normalizeMemo as normalizeReportCheckMemo, buildReportCheckView, markReportChecked, unmarkReportChecked } from './lib/reportChecks.mjs';
import { DAILY_REPORT_LEVELS, DAILY_REPORT_SCHEMA_SQL, dailyReportCumulativeFrom, dailyReportRange, dailyReportWarnings, normalizeDailyReportSettings, normalizeDailyReportText } from './lib/dailyReport.mjs';
import { canViewLedger, canViewSettlement, SETTLEMENT_HISTORY_ACTIONS, canEditLedger, planLedgerCleanup, planBonusMigration, planBoardImport, parseBoardPaste, normalizeEntryInput, normalizePartnerInput, entryFromRow, changedFields, describeLedgerHistory, ledgerExportTable, LEDGER_HISTORY_ACTIONS, LEDGER_HISTORY_PAGE_SIZE } from './lib/adLedger.mjs';
import { SECURITY_LOG_PAGE_SIZE, SECURITY_LOG_INDEX_SQL, normalizeSecurityLogKind, normalizeSecurityLogResult, buildSecurityLogQuery, describeSecurityLog, idsInSecurityLogs, campaignLogsNeedingNames, inferScheduledLogs, targetKey } from './lib/securityLogs.mjs';
import { AI_KEY_PROVIDER_LABEL, AI_KEY_TEST_MAX_TOKENS, normalizeAiProvider, normalizeAiModel, aiKeyFormatError, aiKeyHint, resolveAiAdvertiser, aiUsageFromResponse, aiKeyErrorMessage, normalizeUsageDays, summarizeAiCalls } from './lib/aiKeys.mjs';
import { NAVER_CREATE_ACTION, normalizeNaverCreatePlan, planHash, planSummary, executeNaverCreatePlan } from './lib/naverCampaignCreate.mjs';

// 요청 처리 중 예상하지 못한 예외가 있어도 서버 프로세스 전체가 죽지 않도록 최상위
// 안전장치를 둡니다. 개별 요청 핸들러에서 이미 잡히지 않은 예외만 여기서 잡습니다.
process.on('uncaughtException', (error) => {
  console.error('[안내] 처리되지 않은 오류가 있었지만 서버는 계속 실행됩니다:', error?.message || error);
});
process.on('unhandledRejection', (reason) => {
  console.error('[안내] 처리되지 않은 Promise 오류가 있었지만 서버는 계속 실행됩니다:', reason);
});

const baseDir = path.dirname(fileURLToPath(import.meta.url));

// 로컬 개발 편의를 위해 .env 파일이 있으면 읽어서 process.env에 채워 넣습니다. 이미 실제
// 환경(Railway Variables 등)에 설정된 값은 덮어쓰지 않습니다 - 배포 환경에는 보통 .env
// 파일 자체가 없으므로 이 블록은 아무 영향이 없고, 로컬에서만 의미가 있습니다.
try {
  const envPath = path.join(baseDir, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && !(key in process.env)) process.env[key] = value;
    }
  }
} catch (error) {
  console.error('[안내] .env 파일을 읽는 중 문제가 있었지만 서버는 계속 실행됩니다:', error?.message || error);
}

const root = path.join(baseDir, 'dist');
const port = Number(process.env.PORT || 5173);
const isPublicRuntime = process.env.NODE_ENV === 'production'
  || Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_PROJECT_ID);
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.json':'application/json; charset=utf-8', '.webmanifest':'application/manifest+json; charset=utf-8' };


/* ========================================================================
   HOWTOM 최소 백엔드 저장소
   -----------------------------------------------------------------------
   - 초기값은 완전한 Zero State입니다. 샘플/시드 데이터는 넣지 않습니다.
   - Railway에서는 Volume을 /data 등에 마운트하고 HOWTOM_DATA_DIR=/data 로
     지정하면 재배포/재시작 후에도 데이터가 유지됩니다.
   - Volume이 없으면 프로젝트의 .data/howtom-db.json에 저장됩니다.
   ======================================================================== */
const DATA_DIR = process.env.HOWTOM_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(baseDir, '.data');
const DB_FILE = path.join(DATA_DIR, 'howtom-db.json');
const EMPTY_DB = Object.freeze({ advertisers: [], blogProjects: [], blogStyles: [], blogAssets: [], logs: [], dailyMetrics: [], campaignMetrics: [], creativeMetrics: [], creativeDailyMetrics: [], keywordMetrics: [], keywordDailyMetrics: [], syncValidationLogs: [], scheduleSlots: [] });

function ensureDbFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify(EMPTY_DB, null, 2), 'utf8');
}
function readDb() {
  ensureDbFile();
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return {
      advertisers: Array.isArray(parsed.advertisers) ? parsed.advertisers : [],
      blogProjects: Array.isArray(parsed.blogProjects) ? parsed.blogProjects : [],
      blogStyles: Array.isArray(parsed.blogStyles) ? parsed.blogStyles : [],
      blogAssets: Array.isArray(parsed.blogAssets) ? parsed.blogAssets : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      dailyMetrics: Array.isArray(parsed.dailyMetrics) ? parsed.dailyMetrics : [],
      campaignMetrics: Array.isArray(parsed.campaignMetrics) ? parsed.campaignMetrics : [],
      creativeMetrics: Array.isArray(parsed.creativeMetrics) ? parsed.creativeMetrics : [],
      creativeDailyMetrics: Array.isArray(parsed.creativeDailyMetrics) ? parsed.creativeDailyMetrics : [],
      keywordMetrics: Array.isArray(parsed.keywordMetrics) ? parsed.keywordMetrics : [],
      keywordDailyMetrics: Array.isArray(parsed.keywordDailyMetrics) ? parsed.keywordDailyMetrics : [],
      syncValidationLogs: Array.isArray(parsed.syncValidationLogs) ? parsed.syncValidationLogs : [],
      scheduleSlots: Array.isArray(parsed.scheduleSlots) ? parsed.scheduleSlots : [],
    };
  } catch {
    return { advertisers: [], blogProjects: [], blogStyles: [], blogAssets: [], logs: [], dailyMetrics: [], campaignMetrics: [], creativeMetrics: [], creativeDailyMetrics: [], keywordMetrics: [], keywordDailyMetrics: [], syncValidationLogs: [], scheduleSlots: [] };
  }
}
function writeDb(next) {
  ensureDbFile();
  const temp = `${DB_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(temp, DB_FILE);
}
function mutateDb(mutator) {
  const db = readDb();
  const result = mutator(db);
  writeDb(db);
  return result;
}
function makeId(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}
function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return String(forwarded).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}
// ── 로그인 Rate Limit ─────────────────────────────────────────────────────────
const _loginAttempts = new Map();
function checkLoginRateLimit(ip) {
  const now = Date.now();
  const e = _loginAttempts.get(ip);
  if (!e || e.resetAt < now) { _loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 }); return true; }
  if (e.count >= 10) return false;
  e.count++;
  return true;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of _loginAttempts) if (v.resetAt < now) _loginAttempts.delete(k); }, 3_600_000);
/** 접속/보안 기록(로그인 성공·실패 등)을 DB에 남깁니다. 최근 500건만 보관합니다. */
function cleanText(value, max = 5000) {
  return String(value ?? '').trim().slice(0, max);
}
function isAuthorizedRequest(req) {
  return Boolean(verifyToken(bearerToken(req)));
}

// ── Task 4: SSRF 방어 ─────────────────────────────────────────────────────────
// _isPrivateIp, SSRF_BLOCKED_HOSTS, validateSsrfUrl → lib/authHelpers.mjs 에서 import됩니다.
async function ssrfSafeFetch(rawUrl, { maxRedirects = 3, timeoutMs = 8000, maxBodyBytes = 2 * 1024 * 1024 } = {}) {
  let currentUrl = rawUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    await validateSsrfUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp;
    try {
      resp = await fetch(currentUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal, redirect: 'manual' });
    } finally { clearTimeout(timer); }
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) throw Object.assign(new Error('리다이렉트 위치가 없습니다.'), { status: 502 });
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    // 응답 본문 크기 제한 + P1: body reading에도 timeout을 적용합니다.
    // 응답 헤더 수신 후 timer가 이미 clearTimeout되므로, body reading용 새 AbortController를 사용합니다.
    // slow response(2MB 미만 데이터를 아주 천천히 보내는 경우) 연결 점유 문제를 차단합니다.
    const bodyController = new AbortController();
    const bodyTimer = setTimeout(() => bodyController.abort(), timeoutMs);
    const chunks = []; let total = 0;
    const reader = resp.body.getReader();
    try {
      while (true) {
        if (bodyController.signal.aborted) {
          reader.cancel();
          throw Object.assign(new Error('응답 본문 읽기 시간이 초과됐습니다.'), { status: 502 });
        }
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxBodyBytes) { reader.cancel(); throw Object.assign(new Error('응답 크기가 2MB를 초과합니다.'), { status: 502 }); }
        chunks.push(value);
      }
    } finally { clearTimeout(bodyTimer); }
    const text = new TextDecoder().decode(Buffer.concat(chunks.map(c => Buffer.from(c))));
    return { text, status: resp.status, finalUrl: currentUrl };
  }
  throw Object.assign(new Error('리다이렉트 횟수(3회)를 초과했습니다.'), { status: 502 });
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function sendJson(res, status, payload) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}
/** 큰 목록 응답용: 브라우저가 gzip을 받으면 압축해서 보냅니다(광고계정 장부처럼 수천 줄인 목록). */
function sendJsonCompressed(req, res, status, payload) {
  const body = JSON.stringify(payload);
  if (body.length < 20_000 || !/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return sendJson(res, status, payload);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
  res.end(zlib.gzipSync(body));
}

/* ========================================================================
   인증 백엔드 (JWT, 외부 패키지 없이 node:crypto만 사용)
   -----------------------------------------------------------------------
   - 관리자 1계정 로그인용 최소 구현입니다. 광고주별 다중 계정·DB 연동이
     필요해지면 이 부분을 실제 사용자 테이블(Postgres 등)로 교체하세요.
   - 비밀번호는 코드에 넣지 않고 Railway 환경변수로만 주입합니다.
     HOWTOM_ADMIN_EMAIL, HOWTOM_ADMIN_PASSWORD, JWT_SECRET 3개가 필요합니다.
   ======================================================================== */
const JWT_SECRET = process.env.JWT_SECRET || '';

/* ========================================================================
   PostgreSQL (멀티테넌트 SaaS 전환용) — 이 단계에서는 "그림자 저장소"입니다.
   실제 서비스는 여전히 JSON 파일로 동작하고, Postgres에는 관리자가 마이그레이션을
   실행했을 때만 데이터가 채워집니다. 다음 단계에서 실제 읽기/쓰기를 Postgres로 옮깁니다.
   ======================================================================== */
const DATABASE_URL = process.env.DATABASE_URL || '';
let pgPool = null;
if (DATABASE_URL) {
  try {
    const pgModule = await import('pg');
    const pg = pgModule.default || pgModule;
    // pg 드라이버는 기본적으로 NUMERIC(소수 가능한 숫자) 컬럼을 문자열로 돌려줍니다.
    // 이걸 그대로 두면 "1000" + "2000" 같은 덧셈이 3000이 아니라 "10002000"(문자열 이어붙이기)이 되어버려서,
    // 반드시 실제 숫자(float)로 파싱하도록 설정해야 합니다.
    pg.types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val))); // 1700 = NUMERIC OID
    pg.types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10))); // 20 = BIGINT OID (노출수/클릭수 등)
    // connectionTimeoutMillis 기본값은 0(무한 대기)입니다. DB 커넥션 슬롯이 부족하거나
    // 네트워크가 지연되면 pgPool.connect()가 영원히 멈춰서, 그 위에 걸어둔 lock_timeout/
    // statement_timeout(연결이 맺어진 뒤에만 적용됨)도 무용지물이 되고 서버가 포트를 못 열어
    // 헬스체크가 5분 내내 실패하는 사고가 있었습니다(실제 발생). 연결 시도 자체에도
    // 반드시 시간 제한을 둡니다. idleTimeoutMillis는 반복 재시작으로 남을 수 있는 유휴
    // 커넥션을 빨리 정리해 DB 쪽 커넥션 슬롯 고갈을 줄여줍니다.
    pgPool = new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      // 장기 네이버 동기화는 매체 API 호출 사이에 DB를 30초 이상 안 쓰는 구간이 자주 생깁니다.
      // idleTimeout이 너무 짧으면 매 구간 후반마다 기존 연결이 닫혀 새 연결을 다시 맺어야 하고,
      // Railway Postgres가 순간적으로 느릴 때 `timeout exceeded when trying to connect`가 발생할 수 있습니다.
      // 연결 대기시간은 20초로 늘리고, 풀 크기는 작게 고정해 DB connection slot을 과점유하지 않으며,
      // idle 연결은 2분 동안 유지해 장기 작업 도중 불필요한 재연결을 줄입니다.
      connectionTimeoutMillis: 20_000,
      idleTimeoutMillis: 120_000,
      max: 5,
    });
    // 풀에서 커넥션 관련 에러가 나도(예: 유휴 커넥션이 DB 쪽에서 끊김) 서버 전체가 죽지
    // 않도록 처리합니다. 이 이벤트를 안 받으면 Node가 처리되지 않은 예외로 보고 프로세스를
    // 종료시킬 수 있습니다.
    pgPool.on('error', (err) => console.error('[pg pool 오류] 유휴 커넥션에서 오류가 발생했지만 서버는 계속 실행됩니다:', err?.message || err));
  } catch (error) {
    console.error('[오류] DATABASE_URL이 설정됐지만 pg 패키지를 불러오지 못했습니다:', error?.message || error);
    if (isPublicRuntime) process.exit(1);
  }
}


// Railway/Postgres에서 장시간 작업 중 일시적인 connection 획득 실패가 발생해도
// 이미 수집한 수개월치 데이터를 통째로 `실패`로 돌리지 않도록 DB 쿼리만 짧게 재시도합니다.
// statement 오류/SQL 오류는 재시도하지 않고 즉시 throw합니다.
function isTransientPgConnectionError(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || error || '').toLowerCase();
  return [
    '08000', '08003', '08006', '08001', // connection exception 계열
    '57P01', '57P02', '57P03',          // 서버 재시작/연결 불가
    '53300',                             // too_many_connections
  ].includes(code)
    || msg.includes('timeout exceeded when trying to connect')
    || msg.includes('connection terminated unexpectedly')
    || msg.includes('connection terminated due to connection timeout')
    || msg.includes('too many clients')
    || msg.includes('remaining connection slots are reserved')
    || msg.includes('econnreset')
    || msg.includes('etimedout')
    || msg.includes('econnrefused')
    || msg.includes('epipe');
}

async function pgQueryWithRetry(text, params = [], options = {}) {
  if (!pgPool) throw new Error('DATABASE_URL이 설정되지 않아 PostgreSQL을 사용할 수 없습니다.');
  const maxAttempts = Math.max(1, Number(options.maxAttempts || 4));
  const label = options.label || 'DB query';
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await pgPool.query(text, params);
    } catch (error) {
      lastError = error;
      if (!isTransientPgConnectionError(error) || attempt >= maxAttempts) throw error;
      const delayMs = Math.min(8_000, 1_000 * (2 ** (attempt - 1))) + Math.floor(Math.random() * 250);
      console.warn(`[pg 재시도] ${label} ${attempt}/${maxAttempts} 실패: ${error?.message || error} → ${delayMs}ms 후 재시도`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

// ── 스키마 자동 적용 ─────────────────────────────────────────────────────
// 지금까지는 db/schema.sql이 "관리자 > 마이그레이션" 버튼을 누를 때만 실행됐습니다.
// 그래서 새 컬럼이 추가된 코드를 배포해도 DB에는 그 컬럼이 없어서, 예를 들어
// sync_validation_logs.account_id가 없으면 '데이터 수집 현황'(/api/integrations/status)이
// "column does not exist" 500으로 죽고 화면에는 아무 기록도 안 보이는 문제가 있었습니다.
// schema.sql은 전부 IF NOT EXISTS(테이블/인덱스/컬럼)라 몇 번을 실행해도 안전하므로,
// 서버가 뜰 때마다 적용해서 코드와 DB 스키마가 항상 같이 움직이게 합니다.
//
// (중요) ALTER TABLE은 해당 테이블에 배타적 잠금이 필요합니다. 네이버 동기화처럼
// 오래 걸리는 백그라운드 작업이 같은 테이블에 계속 쓰기 작업을 하고 있으면, 배포 시
// 이 잠금 요청이 무한정 대기하면서 서버가 포트를 열지 못해 헬스체크가 타임아웃되고
// 배포 자체가 실패하는 사고가 있었습니다(실제 발생). 그래서 잠금/전체 대기시간에
// 짧은 제한을 걸어, 잠금 경합이 있어도 몇 초 안에 포기하고 서버 시작을 계속합니다.
// (스키마 적용을 못 해도 기존 컬럼이 이미 있다면 서비스에는 지장이 없고, 다음 배포
// 때 경합이 없으면 정상적으로 적용됩니다.)
if (pgPool) {
  try {
    const schemaSql = fs.readFileSync(path.join(baseDir, 'db', 'schema.sql'), 'utf8');
    const client = await pgPool.connect();
    try {
      // lock_timeout: 잠금을 5초 내 못 얻으면 Postgres가 즉시 에러로 실패시킵니다(무한 대기 방지).
      // statement_timeout: 잠금을 얻은 뒤에도 실행이 20초를 넘으면 중단시킵니다(대용량 테이블 대비 안전망).
      await client.query(`SET lock_timeout = '5s'`);
      await client.query(`SET statement_timeout = '20s'`);
      await client.query(schemaSql);
      console.log('[스키마] db/schema.sql 자동 적용 완료 - 새 테이블/컬럼이 반영됐습니다.');
      // 기존 DB 업그레이드를 위한 독립 마이그레이션:
      // schema.sql에 없는 신규 컬럼은 여기서 IF NOT EXISTS로 안전하게 추가합니다.
      // 전체 마이그레이션 재실행 없이 기존 운영 환경에 적용됩니다.
      await client.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_guidelines JSONB`);
      await client.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS auto_sync_last_run_at TIMESTAMPTZ`);
      await client.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS auto_sync_last_result JSONB`);
      await client.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS report_metric_catalog JSONB`);
      await client.query(`ALTER TABLE usage_events ADD COLUMN IF NOT EXISTS result JSONB`);
      console.log('[스키마] 독립 컬럼 마이그레이션 완료');
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('[스키마] db/schema.sql 자동 적용 건너뜀(서버 시작은 계속 진행합니다) -', error?.message || error);
  }
}

// Meta 여러 광고계정(extra_account_ids)은 광고주 목록·동기화가 바로 읽는 칸이라, 위 schema.sql 적용이
// 잠금 경합으로 통째로 건너뛰어져도 이 칸만은 따로 다시 시도합니다(1분 간격, 최대 10번).
if (pgPool) {
  const ensureExtraAccountIds = async (attempt = 1) => {
    const client = await pgPool.connect().catch(() => null);
    if (!client) return;
    try {
      await client.query(`SET lock_timeout = '5s'`);
      await client.query(`ALTER TABLE media_accounts ADD COLUMN IF NOT EXISTS extra_account_ids TEXT[] NOT NULL DEFAULT '{}'`);
    } catch (error) {
      console.error(`[스키마] media_accounts.extra_account_ids 추가 실패(${attempt}/10) -`, error?.message || error);
      if (attempt < 10) setTimeout(() => ensureExtraAccountIds(attempt + 1), 60_000).unref?.();
    } finally {
      client.release();
    }
  };
  await ensureExtraAccountIds();
}

// 광고주 이메일 초대 칸(onboarding_status, invite_email)도 광고주 목록이 바로 읽는 칸이라 따로 다시 시도합니다.
if (pgPool) {
  const ensureAdvertiserOnboarding = async (attempt = 1) => {
    const client = await pgPool.connect().catch(() => null);
    if (!client) return;
    try {
      await client.query(`SET lock_timeout = '5s'`);
      await client.query(`ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS onboarding_status TEXT NOT NULL DEFAULT 'active'`);
      await client.query(`ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS invite_email TEXT`);
    } catch (error) {
      console.error(`[스키마] advertisers.onboarding_status 추가 실패(${attempt}/10) -`, error?.message || error);
      if (attempt < 10) setTimeout(() => ensureAdvertiserOnboarding(attempt + 1), 60_000).unref?.();
    } finally {
      client.release();
    }
  };
  await ensureAdvertiserOnboarding();
}

// 활동 기록(activity_logs)은 추가만 되게 합니다 - 수정·삭제·비우기는 DB 트리거가 막습니다(광고주 > 활동 기록, 접속·보안 기록).
// 광고주별 조회 색인도 여기서 만듭니다. schema.sql과 따로 두어, 이 부분이 실패해도 다른 스키마 적용에 영향이 없게 합니다.
if (pgPool) {
  const ensureActivityLogAppendOnly = async (attempt = 1) => {
    const client = await pgPool.connect().catch(() => null);
    if (!client) return;
    try {
      await client.query(`SET lock_timeout = '5s'`);
      await client.query(`SET statement_timeout = '60s'`);
      for (const sql of [...ACTIVITY_LOG_APPEND_ONLY_SQL, ...SECURITY_LOG_INDEX_SQL]) await client.query(sql);
      console.log('[스키마] activity_logs 추가 전용(수정·삭제 불가) 설정 완료');
    } catch (error) {
      console.error(`[스키마] activity_logs 추가 전용 설정 실패(${attempt}/10) -`, error?.message || error);
      if (attempt < 10) setTimeout(() => ensureActivityLogAppendOnly(attempt + 1), 60_000).unref?.();
    } finally {
      client.release();
    }
  };
  void ensureActivityLogAppendOnly();
}

const ENCRYPTION_KEY_HEX = process.env.SECRET_ENCRYPTION_KEY || '';
const ENCRYPTION_KEY = ENCRYPTION_KEY_HEX.length === 64 ? Buffer.from(ENCRYPTION_KEY_HEX, 'hex') : null;
function encryptSecret(plaintext) {
  if (!plaintext || !ENCRYPTION_KEY) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}
function decryptSecret(encoded) {
  if (!encoded || !ENCRYPTION_KEY) return null;
  const buf = Buffer.from(encoded, 'base64');
  const iv = buf.subarray(0, 12), authTag = buf.subarray(12, 28), encrypted = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derived) => err ? reject(err) : resolve(derived));
  });
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

// 현재는 테넌트(고객사)가 "howtom" 하나뿐입니다. 실제 회원가입/다중 테넌트 로그인이
// 만들어지기 전까지는, 로그인한 관리자를 항상 이 테넌트로 취급합니다. 매 요청마다
// DB를 조회하지 않도록 한 번 조회한 뒤 캐시합니다.
let cachedTenantId = null;
async function getCurrentTenantId() {
  if (cachedTenantId) return cachedTenantId;
  if (!pgPool) return null;
  const res = await pgPool.query(`SELECT id FROM tenants WHERE slug = 'howtom' LIMIT 1`);
  cachedTenantId = res.rows[0]?.id || null;
  return cachedTenantId;
}

/** 접속/보안/연동 로그를 남깁니다 - '접속·보안 기록' 화면이 이 값을 읽습니다. */
async function addLog(entry) {
  if (!pgPool) return; // Postgres 미설정 환경(예: 로컬 개발)에서는 조용히 건너뜁니다.
  const tenantId = await getCurrentTenantId();
  await pgPool.query(`INSERT INTO activity_logs (tenant_id, action, data) VALUES ($1,$2,$3)`, [tenantId, entry.action || 'unknown', JSON.stringify(entry)]).catch(err => console.error('[addLog 실패]', err?.message || err));
}
/** 기록에 남길 처리자 이름(나중에 계정이 지워져도 기록에서 읽을 수 있게 그때 이름을 함께 남깁니다). */
function actorNameOf(requester) {
  return String(requester?.name || requester?.email || '').slice(0, 100) || null;
}
/** 팀원 담당 광고주 범위 변경을 광고주별로 기록합니다(광고주 > 활동 기록). before/after: null = 전체 광고주. */
async function logScopeChange({ targetUserId, targetName, before, after, requester, via }) {
  for (const entry of scopeChangeEntries(before, after)) {
    await addLog({ action: 'user_scope_changed', ...entry, targetUserId: String(targetUserId), targetName: targetName || null, actorId: requester?.id, actorName: actorNameOf(requester), via: via || 'edit' });
  }
}

/**
 * JSON 시절의 readDb()와 같은 모양(shape)을 PostgreSQL에서 만들어 돌려줍니다. 성과 데이터를
 * 다루는 여러 화면(전환 퍼널/캠페인·소재·키워드 분석 등)이 기존의 필터링·집계 로직을
 * 그대로 재사용할 수 있도록, 컬럼명을 JSON 시절과 동일한 camelCase로 맞춰서 반환합니다.
 */
/**
 * tenantId의 데이터를 읽어옵니다. filters(from/to/advertiserId/channels)를 넘기면
 * SQL 단계에서 미리 걸러서 가져오므로, 데이터가 쌓일수록 전체를 다 읽어와서 자바스크립트로
 * 거르던 예전 방식보다 훨씬 빠릅니다. filters를 생략하면(관리자 화면 등) 예전처럼 전체를 읽습니다.
 */
async function pgReadDb(tenantId, filters = {}) {
  const { from, to, advertiserId, channels, tables } = filters;
  // (2026-12-08) Neon 네트워크 전송량(egress) 한도 초과 사고 대응.
  // 예전에는 어떤 API든 성과 4개 테이블 + 검증로그 + 활동로그를 전부 읽어서, 홈 화면 한 번에
  // 키워드/소재 일별 테이블(가장 큰 테이블)을 3번씩 DB에서 내려받았습니다. 이제 tables로
  // 필요한 테이블만 읽습니다. tables를 생략하면 예전처럼 전부 읽습니다.
  const want = (key) => !Array.isArray(tables) || tables.includes(key);
  const EMPTY = Promise.resolve({ rows: [] });
  // 일별/캠페인별/소재별/키워드별 4개 테이블에 공통으로 적용할 WHERE 조각을 만듭니다.
  // 파라미터 번호($2, $3...)는 테이블마다 다시 매겨야 하므로, 이 함수가 그 값들을 직접 만들어 돌려줍니다.
  function dateScopedWhere() {
    const clauses = ['tenant_id = $1'];
    const params = [tenantId];
    if (from) { params.push(from); clauses.push(`date >= $${params.length}`); }
    if (to) { params.push(to); clauses.push(`date <= $${params.length}`); }
    if (advertiserId) { params.push(advertiserId); clauses.push(`advertiser_id = $${params.length}`); }
    if (channels && channels.length) { params.push(channels); clauses.push(`channel = ANY($${params.length}::text[])`); }
    return { where: clauses.join(' AND '), params };
  }
  const dm = dateScopedWhere(), cm = dateScopedWhere(), cdm = dateScopedWhere(), kdm = dateScopedWhere();
  const [advRes, dmRes, cmRes, cdmRes, kdmRes, svRes, logRes] = await Promise.all([
    pgPool.query(
      `SELECT a.id, a.name,
              COALESCE(json_agg(json_build_object(
                'channel', m.channel, 'status', m.status, 'account_id', m.account_id, 'extra_account_ids', m.extra_account_ids,
                'last_synced_at', m.last_synced_at, 'last_row_count', m.last_row_count, 'last_sync_error', m.last_sync_error
              )) FILTER (WHERE m.id IS NOT NULL), '[]') as accounts
       FROM advertisers a LEFT JOIN media_accounts m ON m.advertiser_id = a.id
       WHERE a.tenant_id = $1 GROUP BY a.id`, [tenantId]),
    !want('daily') ? EMPTY : pgPool.query(`SELECT advertiser_id as "advertiserId", channel, to_char(date,'YYYY-MM-DD') as date, impressions, clicks, spend, db_count as "dbCount", purchases, revenue, add_to_cart as "addToCart", complete_registration as "completeRegistration", initiate_checkout as "initiateCheckout", unconfirmed_count as "unconfirmed" FROM daily_metrics WHERE ${dm.where} ${AD_CHANNELS_EXCLUDE_CLAUSE}`, dm.params),
    !want('campaign') ? EMPTY : pgPool.query(`SELECT advertiser_id as "advertiserId", channel, to_char(date,'YYYY-MM-DD') as date, campaign_id as "campaignId", campaign_name as "campaignName", campaign_type as "campaignType", impressions, clicks, spend, db_count as "dbCount", purchases, revenue, add_to_cart as "addToCart", complete_registration as "completeRegistration", initiate_checkout as "initiateCheckout", unconfirmed_count as "unconfirmed" FROM campaign_daily_metrics WHERE ${cm.where}`, cm.params),
    // 소재 문구·썸네일·캐러셀 같은 긴 텍스트는 날짜와 무관하게 거의 같으므로, 일별 행마다 반복해서
    // 받지 않고(전송량의 대부분이었음) 숫자만 일별로 받은 뒤, 텍스트는 소재당 1행(기간 내 최신값)만 받아 붙입니다.
    !want('creative') ? EMPTY : Promise.all([
      pgPool.query(`SELECT advertiser_id as "advertiserId", channel, to_char(date,'YYYY-MM-DD') as date, campaign_id as "campaignId", campaign_name as "campaignName", campaign_type as "campaignType", adgroup_id as "adgroupId", adgroup_name as "adgroupName", ad_id as "adId", ad_name as "adName", impressions, clicks, spend, db_count as "dbCount", purchases, revenue, add_to_cart as "addToCart", complete_registration as "completeRegistration", initiate_checkout as "initiateCheckout", unconfirmed_count as "unconfirmed" FROM creative_daily_metrics WHERE ${cdm.where}`, cdm.params),
      pgPool.query(`SELECT DISTINCT ON (advertiser_id, channel, ad_id) advertiser_id as "advertiserId", channel, ad_id as "adId", thumbnail_url as "thumbnailUrl", media_type as "mediaType", video_url as "videoUrl", title, body, description, cta, carousel_images as "carouselImages" FROM creative_daily_metrics WHERE ${cdm.where} ORDER BY advertiser_id, channel, ad_id, date DESC`, cdm.params),
    ]).then(([numRes, metaRes]) => {
      const metaMap = new Map(metaRes.rows.map(m => [`${m.advertiserId}|${m.channel}|${m.adId}`, m]));
      return { rows: numRes.rows.map(r => { const m = metaMap.get(`${r.advertiserId}|${r.channel}|${r.adId}`); return { ...r, thumbnailUrl: m?.thumbnailUrl ?? null, mediaType: m?.mediaType ?? null, videoUrl: m?.videoUrl ?? null, title: m?.title ?? null, body: m?.body ?? null, description: m?.description ?? null, cta: m?.cta ?? null, carouselImages: m?.carouselImages ?? null }; }) };
    }),
    !want('keyword') ? EMPTY : filters.aggregateKeywords
      // 키워드 목록 화면은 키워드별 합계만 쓰므로, 일별 원본(키워드 × 날짜) 대신 DB에서 미리 합산해
      // 키워드당 1행만 내려받습니다. 30일이면 전송량이 약 1/30로 줄어듭니다.
      ? pgPool.query(`SELECT advertiser_id as "advertiserId", channel, campaign_id as "campaignId", campaign_name as "campaignName", campaign_type as "campaignType", adgroup_id as "adgroupId", adgroup_name as "adgroupName", keyword_id as "keywordId", keyword, SUM(impressions) as impressions, SUM(clicks) as clicks, SUM(spend) as spend, SUM(db_count) as "dbCount", SUM(purchases) as purchases, SUM(revenue) as revenue, SUM(add_to_cart) as "addToCart", SUM(complete_registration) as "completeRegistration", SUM(initiate_checkout) as "initiateCheckout", SUM(unconfirmed_count) as "unconfirmed" FROM keyword_daily_metrics WHERE ${kdm.where} GROUP BY advertiser_id, channel, campaign_id, campaign_name, campaign_type, adgroup_id, adgroup_name, keyword_id, keyword`, kdm.params)
      : pgPool.query(`SELECT advertiser_id as "advertiserId", channel, to_char(date,'YYYY-MM-DD') as date, campaign_id as "campaignId", campaign_name as "campaignName", campaign_type as "campaignType", adgroup_id as "adgroupId", adgroup_name as "adgroupName", keyword_id as "keywordId", keyword, impressions, clicks, spend, db_count as "dbCount", purchases, revenue, add_to_cart as "addToCart", complete_registration as "completeRegistration", initiate_checkout as "initiateCheckout", unconfirmed_count as "unconfirmed" FROM keyword_daily_metrics WHERE ${kdm.where}`, kdm.params),
    !want('validation') ? EMPTY : pgPool.query(`SELECT id, advertiser_id as "advertiserId", channel, account_id as "accountId", to_char(date_from,'YYYY-MM-DD') as since, to_char(date_to,'YYYY-MM-DD') as until, source_label as "sourceLabel", source_totals as source, stored_totals as stored, delta, ok, created_at as "createdAt" FROM sync_validation_logs WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 500`, [tenantId]),
    !want('logs') ? EMPTY : pgPool.query(`SELECT id, action, data, created_at as "createdAt" FROM activity_logs WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 500`, [tenantId]),
  ]);
  return {
    advertisers: advRes.rows.map(r => ({ id: r.id, name: r.name, accounts: r.accounts || [] })),
    dailyMetrics: dmRes.rows,
    campaignMetrics: cmRes.rows,
    creativeDailyMetrics: cdmRes.rows,
    keywordDailyMetrics: kdmRes.rows,
    syncValidationLogs: svRes.rows,
    // activity_logs의 data(JSONB)에 담긴 세부 필드(advertiserName, email, ip 등)를 펼쳐서, 최상위 컬럼과 합칩니다.
    logs: logRes.rows.map(r => ({ ...(r.data || {}), id: r.id, action: r.action, createdAt: r.createdAt })),
  };
}

const ADMIN_EMAIL = process.env.HOWTOM_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.HOWTOM_ADMIN_PASSWORD || '';
// 미사용 자동 로그아웃 시간(분). Railway 환경변수 SESSION_IDLE_MINUTES로 바꿀 수 있습니다(기본 30분).
const SESSION_IDLE_SECONDS = resolveIdleSeconds(process.env.SESSION_IDLE_MINUTES);

/* ========================================================================
   Meta(Facebook/Instagram) 광고 API 연동
   -----------------------------------------------------------------------
   - META_ACCESS_TOKEN 은 Business Manager의 System User Access Token입니다.
   - 이 토큰은 반드시 Railway Variables로만 주입하고, 코드/깃 저장소에는 절대
     직접 적지 않습니다.
   ======================================================================== */
const META_ACCESS_TOKEN = process.env.META_ACCESS_TOKEN || '';
const META_API_VERSION = process.env.META_API_VERSION || 'v21.0';
const META_GRAPH_BASE = `https://graph.facebook.com/${META_API_VERSION}`;

function metaConfigured() {
  return Boolean(META_ACCESS_TOKEN);
}

/* ========================================================================
   카카오모먼트(카카오 광고) 연동
   -----------------------------------------------------------------------
   구글·Meta처럼 회사 공용 자격증명 하나 + 광고주별 광고계정 ID 구조입니다.
   - 카카오디벨로퍼스 앱 설정은 환경변수로만 보관합니다:
     KAKAO_REST_API_KEY(앱 REST API 키), KAKAO_CLIENT_SECRET(비즈니스 인증 클라이언트 시크릿, 끈 경우 생략),
     KAKAO_MOMENT_REDIRECT_URI(선택, 기본 https://app.howtom.co.kr/api/integrations/kakao-moment/callback)
   - 비즈니스 토큰은 하우투엠 카카오계정으로 화면에서 한 번 로그인해 받고, DB(kakao_moment_auth)에 암호화해 둡니다.
   - 성과 조회만 합니다(쓰기 권한 요청 안 함). 앱 권한 심사 승인 전에는 로그인 단계에서 카카오가 거부합니다.
   ======================================================================== */
const KAKAO_REST_API_KEY = process.env.KAKAO_REST_API_KEY || '';
const KAKAO_CLIENT_SECRET = process.env.KAKAO_CLIENT_SECRET || '';
const KAKAO_MOMENT_SCOPE = process.env.KAKAO_MOMENT_SCOPE || KAKAO_MOMENT_DEFAULT_SCOPE;
function kakaoMomentRedirectUri() {
  return process.env.KAKAO_MOMENT_REDIRECT_URI || `${(process.env.APP_PUBLIC_URL || 'https://app.howtom.co.kr').replace(/\/+$/, '')}${KAKAO_MOMENT_CALLBACK_PATH}`;
}
function kakaoMomentConfigured() {
  return Boolean(KAKAO_REST_API_KEY);
}
function kakaoMomentMissingEnv() {
  const missing = [];
  if (!KAKAO_REST_API_KEY) missing.push('KAKAO_REST_API_KEY');
  if (!ENCRYPTION_KEY) missing.push('SECRET_ENCRYPTION_KEY');
  return missing;
}

async function getKakaoMomentAuth(tenantId) {
  if (!pgPool || !tenantId) return null;
  const r = await pgQueryWithRetry(`SELECT * FROM kakao_moment_auth WHERE tenant_id = $1`, [tenantId], { maxAttempts: 3, label: 'kakao moment auth' });
  const row = r.rows[0];
  if (!row) return null;
  let token = null;
  try { token = decryptSecret(row.access_token_encrypted); } catch { token = null; }
  return { ...row, token };
}

async function getKakaoMomentToken(tenantId) {
  const auth = await getKakaoMomentAuth(tenantId);
  if (!auth?.token) throw Object.assign(new Error('카카오 비즈니스 로그인이 아직 안 돼 있습니다. 광고계정 연동 > 카카오모먼트에서 카카오 비즈니스 로그인을 먼저 해 주세요.'), { status: 400 });
  return auth.token;
}

// 카카오 API는 광고계정·앱마다 호출 간격 제한이 있어(보고서 5초에 1번 등) 같은 키로는 순서대로, 간격을 두고 부릅니다.
const kakaoNextCallAt = new Map();
async function kakaoThrottle(key, intervalMs) {
  const now = Date.now();
  const at = Math.max(now, kakaoNextCallAt.get(key) || 0);
  kakaoNextCallAt.set(key, at + intervalMs);
  if (at > now) await new Promise(r => setTimeout(r, at - now));
}

async function kakaoMomentRequest(path, { token, adAccountId, params = {}, interval = 'list' } = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) qs.set(k, v.join(','));
    else qs.set(k, String(v));
  }
  const url = `${KAKAO_MOMENT_API_BASE}${path}${qs.toString() ? `?${qs}` : ''}`;
  const throttleKey = `${adAccountId || 'app'}|${interval}|${path.includes('/report') ? path : 'list'}`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    await kakaoThrottle(throttleKey, KAKAO_REPORT_INTERVAL_MS[interval] || 1_100);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, ...(adAccountId ? { adAccountId: String(adAccountId) } : {}) },
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { message: text.slice(0, 300) }; }
    if (res.ok && !(body && typeof body.code === 'number' && body.code < 0)) return body;
    if (res.status === 429 && attempt === 1) { await new Promise(r => setTimeout(r, 6_000)); continue; }
    throw Object.assign(new Error(kakaoErrorMessage(res.status, body)), { status: res.status === 401 ? 401 : 502, kakaoStatus: res.status });
  }
  throw new Error('카카오 API 호출에 실패했습니다.');
}

async function kakaoMomentListAdAccounts(token) {
  const out = [];
  for (let page = 0; page < 50; page++) {
    const body = await kakaoMomentRequest('/openapi/v4/adAccounts/pages', { token, params: { config: 'ON,OFF', page, size: 50 } });
    for (const item of listContent(body)) { const a = normalizeKakaoAdAccount(item); if (a) out.push(a); }
    const totalPages = Number(body?.totalPages);
    if (!Number.isFinite(totalPages) || page + 1 >= totalPages) break;
  }
  return out;
}

/** 카카오모먼트 쓰기 요청(PUT). 성공하면 본문 없이 200이 옵니다. 같은 광고계정은 5초 간격으로 보냅니다. */
async function kakaoMomentWrite(path, { token, adAccountId, bodyText }) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await kakaoThrottle(`${adAccountId}|write`, KAKAO_WRITE_INTERVAL_MS);
    const res = await fetch(`${KAKAO_MOMENT_API_BASE}${path}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, adAccountId: String(adAccountId), 'Content-Type': 'application/json' },
      body: bodyText,
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { message: text.slice(0, 300) }; }
    if (res.ok && !(body && typeof body.code === 'number' && body.code < 0)) return body;
    if (res.status === 429 && attempt === 1) { await new Promise(r => setTimeout(r, 6_000)); continue; }
    throw Object.assign(new Error(kakaoErrorMessage(res.status, body)), { status: res.status === 401 ? 401 : 502, kakaoStatus: res.status });
  }
  throw new Error('카카오 API 호출에 실패했습니다.');
}

/** 광고계정의 캠페인 목록(꺼진 것 포함, 삭제 제외). 목록에는 예산이 없습니다. */
async function kakaoMomentListCampaigns(token, adAccountId, { activeOnly = false } = {}) {
  const body = await kakaoMomentRequest('/openapi/v4/campaigns', { token, adAccountId, params: activeOnly ? { config: 'ON' } : {} });
  return listContent(body).filter(c => c && c.id !== undefined && c.id !== null && String(c.config || '').toUpperCase() !== 'DEL');
}

/** 메시지광고 API는 POST + channel-profile-id 헤더를 씁니다(조회도 POST). */
async function kakaoMomentPostJson(path, { token, adAccountId, profileId, params = {}, body = {} }) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const url = `${KAKAO_MOMENT_API_BASE}${path}${qs.toString() ? `?${qs}` : ''}`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    await kakaoThrottle(`${adAccountId}|message`, KAKAO_REPORT_INTERVAL_MS.list);
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, adAccountId: String(adAccountId), 'channel-profile-id': String(profileId), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { message: text.slice(0, 300) }; }
    if (res.ok && !(parsed && typeof parsed.code === 'number' && parsed.code < 0)) return parsed;
    if (res.status === 429 && attempt === 1) { await new Promise(r => setTimeout(r, 6_000)); continue; }
    throw Object.assign(new Error(kakaoErrorMessage(res.status, parsed)), { status: res.status === 401 ? 401 : 502, kakaoStatus: res.status });
  }
  throw new Error('카카오 API 호출에 실패했습니다.');
}

/**
 * 광고계정의 메시지광고와 메시지별 누적 성과(발송·열람·클릭·비용)를 받아옵니다.
 * 채널 프로필(카카오톡 채널)마다 목록을 읽습니다. 로그인한 카카오계정이 채널 관리자가 아니면 채널이 0개로 옵니다.
 */
async function kakaoMomentFetchMessageAds(token, adAccountId, { days }) {
  const profiles = normalizeKakaoChannelProfiles(await kakaoMomentRequest(KAKAO_CHANNEL_PROFILES_PATH, { token, adAccountId }));
  const from = kakaoKstDate(new Date(), -Math.min(730, Math.max(KAKAO_MESSAGE_MIN_DAYS, Number(days) || 0)));
  const to = kakaoKstDate(new Date());
  const rows = [], errors = [];
  for (const profile of profiles) {
    try {
      for (let page = 0; page < 20; page++) {
        const body = await kakaoMomentPostJson(KAKAO_MESSAGE_ADS_PATH, { token, adAccountId, profileId: profile.id, params: { page, limit: KAKAO_MESSAGE_PAGE_SIZE, from, to }, body: {} });
        for (const item of listContent(body)) { const r = normalizeKakaoMessageAd(item, profile); if (r) rows.push(r); }
        const totalPages = Number(body?.totalPages);
        if (body?.last === true || !Number.isFinite(totalPages) || page + 1 >= totalPages) break;
      }
    } catch (error) {
      // 채널 하나가 실패해도(권한 없음 등) 나머지 채널은 계속 읽습니다.
      errors.push(`${profile.name}: ${error?.message || error}`);
      if (error?.kakaoStatus === 401) throw error;
    }
  }
  return { profiles, rows: dedupeMessageAds(rows), errors, from, to };
}

/**
 * 메시지별 구매·구매금액(7일 기준, 발송일부터 오늘까지 누적)을 메시지광고 보고서에서 읽어 행에 붙입니다.
 * 채널 하나가 실패하면 그 채널 메시지는 conversionsKnown=false로 두어 저장된 이전 값을 지킵니다.
 */
async function kakaoMomentFetchMessageConversions(token, adAccountId, rows) {
  const today = kakaoKstDate(new Date());
  const conversions = new Map();
  const readProfiles = new Set(), failedProfiles = new Set();
  const errors = [];
  for (const req of buildMessageReportRequests(rows, today)) {
    if (failedProfiles.has(req.profileId)) continue;
    try {
      const body = await kakaoMomentPostJson(KAKAO_MESSAGE_REPORTS_PATH, { token, adAccountId, profileId: req.profileId, body: req.body });
      for (const [id, c] of parseMessageConversions(body)) conversions.set(id, c);
      readProfiles.add(req.profileId);
    } catch (error) {
      if (error?.kakaoStatus === 401) throw error;
      failedProfiles.add(req.profileId);
      readProfiles.delete(req.profileId);
      errors.push(error?.message || String(error));
    }
  }
  return { rows: attachMessageConversions(rows, conversions, readProfiles), errors, count: conversions.size };
}

/**
 * 카카오 보고서의 메시지 비용 행(캠페인 목록에 없는 번호, "카카오 메시지·기타")을 메시지별 행(msg:번호)으로 나눕니다.
 *  - 동기화가 막 쓴 행(이름이 "·기타")만 나눕니다. 나눈 뒤에는 남은 몫만 "카카오 메시지 나머지"로 두고(0원이면 지움),
 *    같은 날을 다시 동기화하면 보고서 값으로 다시 써지므로 다시 나눕니다. 그래서 비용은 늘 보고서 합계와 같습니다.
 *  - 이미 나눈 날은 메시지별 클릭만 최신으로 바꿉니다.
 *  - 메시지 클릭은 보고서가 0으로 주므로 메시지 성과에서 채우고, 광고계정 일별 클릭은 GREATEST로 맞춥니다.
 */
async function applyKakaoMessageSplit(tenantId, advertiserId, messageRowsIn) {
  // 구매·구매금액은 방금 저장한 kakao_message_ads 값을 씁니다(보고서를 못 읽은 메시지는 이전 값이 남아 있음).
  let messageRows = messageRowsIn;
  try {
    const ids = messageRowsIn.map(m => String(m.messageAdId));
    const stored = ids.length ? await pgQueryWithRetry(`SELECT message_ad_id, purchases, revenue, db_count FROM kakao_message_ads WHERE advertiser_id=$1 AND message_ad_id = ANY($2::text[])`, [advertiserId, ids], { maxAttempts: 3, label: 'kakao message conversions' }) : { rows: [] };
    const byId = new Map(stored.rows.map(r => [String(r.message_ad_id), r]));
    messageRows = messageRowsIn.map(m => { const r = byId.get(String(m.messageAdId)); return r ? { ...m, purchases: Number(r.purchases) || 0, revenue: Number(r.revenue) || 0, dbCount: Number(r.db_count) || 0 } : m; });
  } catch (error) {
    console.warn('[카카오 메시지광고] 저장된 전환 읽기 실패(구매는 이번 값만 씀):', error?.message || error);
  }
  const byDate = new Map();
  for (const m of messageRows) if (m.sendDate) { if (!byDate.has(m.sendDate)) byDate.set(m.sendDate, []); byDate.get(m.sendDate).push(m); }
  const dates = [...byDate.keys()];
  if (!dates.length) return 0;
  const q = (sql, params) => pgQueryWithRetry(sql, params, { maxAttempts: 3, label: 'kakao message split' });
  const rowsRes = await q(
    `SELECT campaign_id, campaign_name, to_char(date, 'YYYY-MM-DD') AS date, spend, purchases, revenue, db_count FROM campaign_daily_metrics
      WHERE advertiser_id=$1 AND channel='kakao' AND date = ANY($2::date[]) AND campaign_name LIKE $3 AND campaign_id NOT LIKE 'msg:%'`,
    [advertiserId, dates, `${KAKAO_MESSAGE_ROW_PREFIX}%`]);
  const upsertMsg = (date, r) => q(
    `INSERT INTO campaign_daily_metrics (tenant_id, advertiser_id, channel, campaign_id, campaign_name, campaign_type, date, impressions, clicks, spend, purchases, revenue, db_count)
     VALUES ($1,$2,'kakao',$3,$4,'메시지',$5::date,0,$6,$7,$8,$9,$10)
     ON CONFLICT (advertiser_id, channel, campaign_id, date) DO UPDATE SET campaign_name=EXCLUDED.campaign_name, campaign_type=EXCLUDED.campaign_type, clicks=EXCLUDED.clicks, spend=EXCLUDED.spend,
       purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue, db_count=EXCLUDED.db_count, updated_at=now()`,
    [tenantId, advertiserId, r.campaignId, cleanText(r.name, 300), date, r.clicks, r.spend, r.purchases || 0, r.revenue || 0, r.dbCount || 0]);
  let written = 0;
  for (const date of dates) {
    const messages = byDate.get(date);
    const dayRows = rowsRes.rows.filter(r => r.date === date).map(r => ({ campaignId: r.campaign_id, name: r.campaign_name, spend: Number(r.spend) || 0, purchases: Number(r.purchases) || 0, revenue: Number(r.revenue) || 0, dbCount: Number(r.db_count) || 0 }));
    const fresh = dayRows.filter(r => !String(r.name).startsWith(KAKAO_MESSAGE_REST_PREFIX));
    if (fresh.length) {
      // 동기화가 보고서 값으로 다시 쓴 날: 그날의 메시지 행을 지우고 다시 나눕니다.
      await q(`DELETE FROM campaign_daily_metrics WHERE advertiser_id=$1 AND channel='kakao' AND date=$2::date AND campaign_id LIKE 'msg:%'`, [advertiserId, date]);
      const assigned = assignMessagesToRows(messages, fresh);
      for (const row of fresh) {
        const split = splitMessageCost(row.spend, assigned.get(String(row.campaignId)) || []);
        for (const r of split.rows) { await upsertMsg(date, r); written++; }
        // 보고서 줄에 구매가 있었다면 메시지 줄로 옮긴 만큼 빼고 남은 것만 둡니다(이중 집계 방지, 합계는 보고서보다 작아지지 않음).
        const sumOf = (k) => split.rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);
        const rest = split.rows.length
          ? { purchases: Math.max(0, row.purchases - sumOf('purchases')), revenue: Math.max(0, row.revenue - sumOf('revenue')), dbCount: Math.max(0, row.dbCount - sumOf('dbCount')) }
          : { purchases: row.purchases, revenue: row.revenue, dbCount: row.dbCount };
        if (split.leftover > 0 || !split.rows.length || rest.revenue > 0 || rest.purchases > 0 || rest.dbCount > 0) {
          await q(`UPDATE campaign_daily_metrics SET spend=$4, clicks=0, campaign_name=$5, purchases=$6, revenue=$7, db_count=$8, updated_at=now() WHERE advertiser_id=$1 AND channel='kakao' AND campaign_id=$2 AND date=$3::date`,
            [advertiserId, row.campaignId, date, split.rows.length ? split.leftover : row.spend, `${KAKAO_MESSAGE_REST_PREFIX} (${row.campaignId})`, rest.purchases, rest.revenue, rest.dbCount]);
        } else {
          await q(`DELETE FROM campaign_daily_metrics WHERE advertiser_id=$1 AND channel='kakao' AND campaign_id=$2 AND date=$3::date`, [advertiserId, row.campaignId, date]);
        }
      }
    } else {
      // 이미 나눈 날: 메시지별 클릭·구매·구매금액만 최신으로(비용은 그대로).
      for (const m of messages) {
        await q(`UPDATE campaign_daily_metrics SET clicks=$4, purchases=$5, revenue=$6, db_count=$7, updated_at=now() WHERE advertiser_id=$1 AND channel='kakao' AND campaign_id=$2 AND date=$3::date`,
          [advertiserId, kakaoMessageCampaignId(m.messageAdId), date, Math.round(Number(m.msgClick) || 0), Math.round(Number(m.purchases) || 0), Number(m.revenue) || 0, Math.round(Number(m.dbCount) || 0)]);
      }
    }
  }
  await q(
    `UPDATE daily_metrics d SET clicks = GREATEST(d.clicks, c.total)
       FROM (SELECT date, SUM(clicks) AS total FROM campaign_daily_metrics WHERE advertiser_id=$1 AND channel='kakao' AND date = ANY($2::date[]) GROUP BY date) c
      WHERE d.advertiser_id=$1 AND d.channel='kakao' AND d.date = c.date`,
    [advertiserId, dates]);
  return written;
}

async function upsertKakaoMessageAds(tenantId, advertiserId, adAccountId, rows) {
  for (const r of rows) {
    await pgQueryWithRetry(
      `INSERT INTO kakao_message_ads (tenant_id, advertiser_id, ad_account_id, message_ad_id, channel_profile_id, channel_name, name, status, message_type, send_at, send_date, cost, msg_send, msg_send_fail, msg_open, msg_click, purchases, revenue, db_count, conversions_checked_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,CASE WHEN $20::boolean THEN now() END,now())
       ON CONFLICT (advertiser_id, message_ad_id) DO UPDATE SET tenant_id=EXCLUDED.tenant_id, ad_account_id=EXCLUDED.ad_account_id,
         channel_profile_id=COALESCE(EXCLUDED.channel_profile_id, kakao_message_ads.channel_profile_id), channel_name=COALESCE(EXCLUDED.channel_name, kakao_message_ads.channel_name),
         name=EXCLUDED.name, status=EXCLUDED.status, message_type=EXCLUDED.message_type, send_at=EXCLUDED.send_at, send_date=EXCLUDED.send_date,
         cost=EXCLUDED.cost, msg_send=EXCLUDED.msg_send, msg_send_fail=EXCLUDED.msg_send_fail, msg_open=EXCLUDED.msg_open, msg_click=EXCLUDED.msg_click,
         purchases=CASE WHEN $20::boolean THEN EXCLUDED.purchases ELSE kakao_message_ads.purchases END,
         revenue=CASE WHEN $20::boolean THEN EXCLUDED.revenue ELSE kakao_message_ads.revenue END,
         db_count=CASE WHEN $20::boolean THEN EXCLUDED.db_count ELSE kakao_message_ads.db_count END,
         conversions_checked_at=CASE WHEN $20::boolean THEN now() ELSE kakao_message_ads.conversions_checked_at END, updated_at=now()`,
      [tenantId, advertiserId, adAccountId, r.messageAdId, r.channelProfileId, r.channelName, cleanText(r.name, 300), r.status, r.messageType, r.sendAt, r.sendDate, r.cost, r.msgSend, r.msgSendFail, r.msgOpen, r.msgClick,
        Math.round(Number(r.purchases) || 0), Number(r.revenue) || 0, Math.round(Number(r.dbCount) || 0), r.conversionsKnown === true],
      { maxAttempts: 3, label: 'kakao message upsert' }
    );
  }
}

/**
 * 광고계정 하나의 성과를 받아옵니다.
 *  - 계정 일별: 광고계정 보고서(level AD_ACCOUNT)
 *  - 캠페인 일별: 광고계정 보고서(level CAMPAIGN) — 한 번에 모든 캠페인
 *  - 소재 일별: 성과가 있었던 캠페인의 광고그룹만 골라 광고그룹 보고서(level CREATIVE), 최근 90일까지
 */
async function kakaoMomentFetchAccount(token, adAccountId, plan) {
  const metricsGroup = KAKAO_METRICS_GROUPS;
  // 자동 수집은 계정당 3분 안에 끝나야 해서, 소재 이름 조회(광고그룹마다 1번)는 100초가 넘으면 멈추고 ID로 저장합니다.
  const startedAt = Date.now();
  const overBudget = () => Date.now() - startedAt > 100_000;
  const accountReport = async (level, range) => {
    const params = range
      ? { adAccountId, level, metricsGroup, timeUnit: 'DAY', start: toKakaoDate(range.since), end: toKakaoDate(range.until) }
      : { adAccountId, level, metricsGroup, datePreset: 'TODAY' };
    const body = await kakaoMomentRequest('/openapi/v4/adAccounts/report', { token, adAccountId, params, interval: 'account' });
    return parseKakaoReportRows(body, level === 'CAMPAIGN' ? 'campaign' : 'account', range ? null : plan.today);
  };
  const ranges = plan.range ? splitDateRange(plan.range.since, plan.range.until) : [];
  const accountRows = [], campaignRows = [];
  for (const range of ranges) {
    accountRows.push(...await accountReport('AD_ACCOUNT', range));
    campaignRows.push(...await accountReport('CAMPAIGN', range));
  }
  if (plan.includeToday) {
    accountRows.push(...await accountReport('AD_ACCOUNT', null));
    campaignRows.push(...await accountReport('CAMPAIGN', null));
  }

  // 캠페인 이름·상태
  const campaigns = listContent(await kakaoMomentRequest('/openapi/v4/campaigns', { token, adAccountId, params: { config: 'ON,OFF,DEL' } }));
  const campaignById = new Map(campaigns.map(c => [String(c.id), c]));

  // 소재 세부: 성과가 있었던 캠페인의 광고그룹만
  const detailSince = plan.detailRange?.since || (plan.includeToday ? plan.today : null);
  const targetCampaignIds = activeCampaignIds(campaignRows, detailSince);
  const adGroups = [];
  for (const campaignId of targetCampaignIds) {
    if (adGroups.length >= KAKAO_MAX_ADGROUPS) break;
    // 보고서에는 캠페인 목록에 없는 번호(예: 메시지광고)도 나옵니다. 그 번호로 광고그룹을 물으면 카카오가
    // "캠페인이 존재하지 않습니다"로 거부해 동기화 전체가 실패했습니다. 목록에 있는 캠페인만 묻고, 하나가 실패해도 계속합니다.
    if (!campaignById.has(String(campaignId))) continue;
    try {
      const list = listContent(await kakaoMomentRequest('/openapi/v4/adGroups', { token, adAccountId, params: { campaignId, config: 'ON,OFF,DEL' } }));
      for (const g of list) if (g?.id !== undefined) adGroups.push({ ...g, campaignId: String(campaignId) });
    } catch (error) {
      if (error?.kakaoStatus === 401) throw error;
      console.warn('[카카오모먼트] 광고그룹 목록 조회 실패(소재 세부만 빠짐):', adAccountId, campaignId, error?.message || error);
    }
  }
  const adGroupById = new Map(adGroups.map(g => [String(g.id), g]));
  const creativeInfo = new Map();
  for (const g of adGroups) {
    if (overBudget()) { console.warn('[카카오모먼트] 소재 이름 조회 시간 초과, 남은 소재는 ID로 저장:', adAccountId); break; }
    try {
      const list = listContent(await kakaoMomentRequest('/openapi/v4/creatives', { token, adAccountId, params: { adGroupId: g.id, config: 'ON,OFF,DEL' } }));
      for (const c of list) if (c?.id !== undefined) creativeInfo.set(String(c.id), { ...c, adGroupId: String(g.id) });
    } catch (error) {
      console.warn('[카카오모먼트] 소재 목록 조회 실패(성과는 ID로 저장):', adAccountId, g.id, error?.message || error);
    }
  }
  const creativeRaw = [];
  const groupIds = adGroups.map(g => String(g.id));
  for (const batch of chunkList(groupIds, KAKAO_ADGROUP_REPORT_BATCH)) {
    const detailRanges = plan.detailRange ? splitDateRange(plan.detailRange.since, plan.detailRange.until) : [];
    for (const range of detailRanges) {
      const body = await kakaoMomentRequest('/openapi/v4/adGroups/report', { token, adAccountId, interval: 'adGroup', params: { adGroupId: batch, level: 'CREATIVE', metricsGroup, timeUnit: 'DAY', start: toKakaoDate(range.since), end: toKakaoDate(range.until) } });
      creativeRaw.push(...parseKakaoReportRows(body, 'creative'));
    }
    if (plan.includeToday) {
      const body = await kakaoMomentRequest('/openapi/v4/adGroups/report', { token, adAccountId, interval: 'adGroup', params: { adGroupId: batch, level: 'CREATIVE', metricsGroup, datePreset: 'TODAY' } });
      creativeRaw.push(...parseKakaoReportRows(body, 'creative', plan.today));
    }
  }

  // 캠페인 목록에 없는 번호는 메시지광고 등 캠페인 밖의 비용입니다. 번호만 보이지 않게 이름을 붙입니다.
  const campaignName = (id) => campaignById.get(String(id))?.name || `${KAKAO_MESSAGE_ROW_PREFIX}·기타 (${id})`;
  const dailyRows = mergeRows(accountRows).map(({ id, ...r }) => r);
  const campaignDaily = mergeRows(campaignRows).map(({ id, ...r }) => ({ ...r, campaignId: id, campaignName: campaignName(id), campaignType: '' }));
  const creativeDaily = mergeRows(creativeRaw).map(({ id, ...r }) => {
    const info = creativeInfo.get(id) || {};
    const group = adGroupById.get(String(info.adGroupId || '')) || {};
    const campaignId = group.campaignId || '';
    return {
      ...r, adId: id, adName: info.name || id,
      adgroupId: info.adGroupId || '', adgroupName: group.name || '',
      campaignId, campaignName: campaignId ? campaignName(campaignId) : '', campaignType: '',
      mediaType: info.format || info.type || null,
      title: info.title || '', body: info.description || '',
    };
  });
  const statuses = {
    campaign: campaigns.map(c => ({ id: String(c.id), name: c.name, status: kakaoEntityStatus(c) })),
    adset: adGroups.map(g => ({ id: String(g.id), name: g.name, status: kakaoEntityStatus(g) })),
    creative: [...creativeInfo.values()].map(c => ({ id: String(c.id), name: c.name, status: kakaoEntityStatus(c) })),
  };
  return { dailyRows, campaignRows: campaignDaily, creativeRows: creativeDaily, statuses, adGroupCount: adGroups.length };
}

/* ========================================================================
   Google Ads API 연동 (REST · GAQL searchStream)
   -----------------------------------------------------------------------
   Meta와 같은 구조입니다. 대행사 MCC(관리자 계정) 하나의 OAuth 자격증명을
   서버 환경변수로만 보관하고, 광고주마다 "어느 하위 광고계정(고객 ID)인지"만
   DB(media_accounts.account_id)에 저장합니다.
   - GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET : Google Cloud OAuth 클라이언트
   - GOOGLE_ADS_REFRESH_TOKEN : MCC에 접근 권한이 있는 구글 계정으로 발급한 refresh token
   - GOOGLE_ADS_LOGIN_CUSTOMER_ID : MCC 고객 ID(하이픈 없이 10자리)
   - GOOGLE_ADS_DEVELOPER_TOKEN : (선택) 예전 방식 개발자 토큰. 2026-09부터 구글이
     Cloud 프로젝트 기준 접근 등급으로 바꾸면서 무시되지만, 있으면 그대로 보냅니다.
   - GOOGLE_ADS_API_VERSION : (선택) 비워두면 v26
   이 값들은 반드시 Railway Variables로만 주입하고, 코드/깃 저장소에는 절대 적지 않습니다.
   ======================================================================== */
const GOOGLE_ADS_CLIENT_ID = process.env.GOOGLE_ADS_CLIENT_ID || '';
const GOOGLE_ADS_CLIENT_SECRET = process.env.GOOGLE_ADS_CLIENT_SECRET || '';
const GOOGLE_ADS_REFRESH_TOKEN = process.env.GOOGLE_ADS_REFRESH_TOKEN || '';
const GOOGLE_ADS_LOGIN_CUSTOMER_ID = String(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || '').replace(/\D/g, '');
const GOOGLE_ADS_DEVELOPER_TOKEN = process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '';
const GOOGLE_ADS_API_VERSION = process.env.GOOGLE_ADS_API_VERSION || 'v26';
const GOOGLE_ADS_BASE = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;

function googleAdsConfigured() {
  return Boolean(GOOGLE_ADS_CLIENT_ID && GOOGLE_ADS_CLIENT_SECRET && GOOGLE_ADS_REFRESH_TOKEN);
}
function googleAdsMissingEnv() {
  return [
    ['GOOGLE_ADS_CLIENT_ID', GOOGLE_ADS_CLIENT_ID], ['GOOGLE_ADS_CLIENT_SECRET', GOOGLE_ADS_CLIENT_SECRET],
    ['GOOGLE_ADS_REFRESH_TOKEN', GOOGLE_ADS_REFRESH_TOKEN], ['GOOGLE_ADS_LOGIN_CUSTOMER_ID', GOOGLE_ADS_LOGIN_CUSTOMER_ID],
  ].filter(([, v]) => !v).map(([k]) => k);
}
/** 화면에서 123-456-7890 형식으로 넣어도 API가 요구하는 숫자 10자리로 맞춥니다. */
function normalizeGoogleCustomerId(value) {
  const id = String(value || '').replace(/\D/g, '');
  if (!/^\d{10}$/.test(id)) throw Object.assign(new Error('구글 광고 고객 ID는 숫자 10자리(예: 123-456-7890)여야 합니다.'), { status: 400 });
  return id;
}

// access token은 1시간 유효합니다. 만료 5분 전까지 재사용해서 요청마다 새로 발급하지 않습니다.
let googleAdsTokenCache = { token: '', expiresAt: 0 };
async function googleAdsAccessToken() {
  if (googleAdsTokenCache.token && Date.now() < googleAdsTokenCache.expiresAt) return googleAdsTokenCache.token;
  if (!googleAdsConfigured()) throw new Error(`구글 광고 API 환경변수가 설정되지 않았습니다: ${googleAdsMissingEnv().join(', ')}`);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_ADS_CLIENT_ID, client_secret: GOOGLE_ADS_CLIENT_SECRET,
      refresh_token: GOOGLE_ADS_REFRESH_TOKEN, grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    // invalid_grant = refresh token 만료/취소(OAuth 앱이 '테스트' 상태면 7일 뒤 만료됩니다)
    const hint = data.error === 'invalid_grant' ? ' (refresh token이 만료됐거나 취소됐습니다. OAuth 동의 화면을 "프로덕션"으로 게시한 뒤 refresh token을 다시 발급해 Railway에 넣어주세요.)' : '';
    throw new Error(`구글 OAuth 토큰 발급 실패: ${data.error_description || data.error || `HTTP ${res.status}`}${hint}`);
  }
  googleAdsTokenCache = { token: data.access_token, expiresAt: Date.now() + Math.max(60, Number(data.expires_in || 3600) - 300) * 1000 };
  return googleAdsTokenCache.token;
}

async function googleAdsHeaders() {
  const headers = { Authorization: `Bearer ${await googleAdsAccessToken()}`, 'Content-Type': 'application/json' };
  if (GOOGLE_ADS_DEVELOPER_TOKEN) headers['developer-token'] = GOOGLE_ADS_DEVELOPER_TOKEN;
  if (GOOGLE_ADS_LOGIN_CUSTOMER_ID) headers['login-customer-id'] = GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  return headers;
}

function googleAdsErrorMessage(data, status) {
  const first = Array.isArray(data) ? data[0] : data;
  const err = first?.error || {};
  const detail = (err.details || []).flatMap(d => d.errors || []).map(e => {
    const code = e.errorCode ? Object.entries(e.errorCode).map(([k, v]) => `${k}=${v}`).join(',') : '';
    return `${e.message || ''}${code ? ` [${code}]` : ''}`;
  }).filter(Boolean).join(' / ');
  return `${detail || err.message || `Google Ads API HTTP ${status}`} · status ${status}`;
}

/** GAQL 한 개를 searchStream으로 실행하고 결과 행을 전부 모아 돌려줍니다. 일시적 오류(429/5xx)는 최대 3회 재시도합니다. */
async function googleAdsSearch(customerId, query, attempt = 1) {
  const res = await fetch(`${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:searchStream`, {
    method: 'POST', headers: await googleAdsHeaders(), body: JSON.stringify({ query }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise(r => setTimeout(r, 1500 * attempt));
      return googleAdsSearch(customerId, query, attempt + 1);
    }
    const msg = googleAdsErrorMessage(data, res.status);
    console.error('[google-ads-api-error]', { customerId, status: res.status, message: msg, query: query.replace(/\s+/g, ' ').slice(0, 200) });
    throw Object.assign(new Error(msg), { httpStatus: res.status });
  }
  return (Array.isArray(data) ? data : []).flatMap(batch => batch.results || []);
}

/** MCC 아래 연결된 광고계정 목록(관리자 계정 제외). 광고주 연결 화면의 선택 목록에 씁니다. */
async function googleAdsListAccounts() {
  if (!GOOGLE_ADS_LOGIN_CUSTOMER_ID) throw new Error('GOOGLE_ADS_LOGIN_CUSTOMER_ID(MCC 고객 ID)가 설정되지 않았습니다.');
  const rows = await googleAdsSearch(GOOGLE_ADS_LOGIN_CUSTOMER_ID, `
    SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager,
           customer_client.status, customer_client.currency_code, customer_client.time_zone
    FROM customer_client
    WHERE customer_client.status = 'ENABLED'`);
  return rows
    .map(r => r.customerClient || {})
    .filter(c => c.id && !c.manager)
    .map(c => {
      const id = String(c.id);
      const pretty = `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}`;
      return { id: pretty, account_id: id, name: c.descriptiveName || pretty, currency: c.currencyCode || '', timeZone: c.timeZone || '' };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

const GOOGLE_CAMPAIGN_TYPE_KO = {
  SEARCH: '검색', DISPLAY: '디스플레이', VIDEO: '동영상(YouTube)', PERFORMANCE_MAX: '실적 최대화',
  SHOPPING: '쇼핑', DEMAND_GEN: '디맨드젠', DISCOVERY: '디맨드젠', MULTI_CHANNEL: '앱', LOCAL: '지역',
  SMART: '스마트', HOTEL: '호텔', LOCAL_SERVICES: '지역 서비스', TRAVEL: '여행',
};
function googleCampaignTypeKo(tp) { return GOOGLE_CAMPAIGN_TYPE_KO[tp] || tp || ''; }

// 구글 전환은 "전환 액션 카테고리"로 구분합니다. 화면의 DB/구매/장바구니/회원가입/결제시작에 맞춰 나눕니다.
// metrics.conversions는 '기본(primary) 전환'만 세므로 구글 광고 화면의 "전환" 열과 같은 기준입니다.
const GOOGLE_CONVERSION_CATEGORY_FIELD = {
  PURCHASE: 'purchases', STORE_SALE: 'purchases',
  ADD_TO_CART: 'addToCart', BEGIN_CHECKOUT: 'initiateCheckout', SIGNUP: 'completeRegistration',
  LEAD: 'dbCount', SUBMIT_LEAD_FORM: 'dbCount', PHONE_CALL_LEAD: 'dbCount', IMPORTED_LEAD: 'dbCount',
  QUALIFIED_LEAD: 'dbCount', CONVERTED_LEAD: 'dbCount', CONTACT: 'dbCount', BOOK_APPOINTMENT: 'dbCount',
  REQUEST_QUOTE: 'dbCount', GET_DIRECTIONS: 'dbCount', DEFAULT: 'dbCount',
  // PAGE_VIEW, ENGAGEMENT, OUTBOUND_CLICK, STORE_VISIT, DOWNLOAD 등 참여성 전환은 집계에서 제외합니다.
};
const GOOGLE_METRIC_FIELDS = 'metrics.impressions, metrics.clicks, metrics.cost_micros';
const GOOGLE_CONV_FIELDS = 'segments.conversion_action_category, metrics.conversions, metrics.conversions_value';

function emptyGoogleConversions() {
  return { dbCount: 0, purchases: 0, revenue: 0, addToCart: 0, completeRegistration: 0, initiateCheckout: 0, unconfirmed: 0 };
}
function gaqlDateRange(since, until) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error('잘못된 날짜 형식입니다.');
  return `segments.date BETWEEN '${since}' AND '${until}'`;
}

/**
 * 한 레벨(account/campaign/ad/keyword)의 일별 성과를 가져옵니다.
 * 노출·클릭·비용과 전환 카테고리 분리는 GAQL에서 같은 쿼리로 묶을 수 없어서(카테고리로
 * 쪼개면 노출 지표를 쓸 수 없음) 두 번 조회한 뒤 date+ID로 합칩니다.
 */
async function googleAdsFetchLevelDaily(customerId, since, until, level) {
  const LEVELS = {
    account: { from: 'customer', identity: '', key: () => '' },
    campaign: {
      from: 'campaign', identity: 'campaign.id, campaign.name, campaign.advertising_channel_type,',
      key: r => String(r.campaign?.id || ''),
    },
    ad: {
      from: 'ad_group_ad',
      identity: 'campaign.id, campaign.name, campaign.advertising_channel_type, ad_group.id, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions, ad_group_ad.ad.responsive_display_ad.headlines, ad_group_ad.ad.responsive_display_ad.descriptions,',
      key: r => String(r.adGroupAd?.ad?.id || ''),
    },
    keyword: {
      from: 'keyword_view',
      identity: 'campaign.id, campaign.name, campaign.advertising_channel_type, ad_group.id, ad_group.name, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type,',
      key: r => `${r.adGroup?.id || ''}~${r.adGroupCriterion?.criterionId || ''}`,
    },
  };
  const cfg = LEVELS[level];
  const out = new Map();
  // 소재·키워드는 계정이 크면 응답이 커지므로 30일 단위로 나눠 조회합니다(Meta와 같은 방식).
  const ranges = level === 'ad' || level === 'keyword' ? splitIntoChunks(since, until, 30) : [{ since, until }];
  for (const range of ranges) {
    const where = gaqlDateRange(range.since, range.until);
    const baseRows = await googleAdsSearch(customerId, `SELECT ${cfg.identity} segments.date, ${GOOGLE_METRIC_FIELDS} FROM ${cfg.from} WHERE ${where}`);
    for (const r of baseRows) {
      const date = r.segments?.date; if (!date) continue;
      const id = cfg.key(r);
      const k = `${date}|${id}`;
      const row = out.get(k) || { date, ...emptyGoogleConversions() };
      row.impressions = (row.impressions || 0) + Number(r.metrics?.impressions || 0);
      row.clicks = (row.clicks || 0) + Number(r.metrics?.clicks || 0);
      row.spend = (row.spend || 0) + Number(r.metrics?.costMicros || 0) / 1_000_000;
      if (level !== 'account') {
        row.campaignId = String(r.campaign?.id || '');
        row.campaignName = r.campaign?.name || '(이름 없음)';
        row.campaignType = googleCampaignTypeKo(r.campaign?.advertisingChannelType);
      }
      if (level === 'ad' || level === 'keyword') {
        row.adgroupId = String(r.adGroup?.id || '');
        row.adgroupName = r.adGroup?.name || '';
      }
      if (level === 'ad') {
        const ad = r.adGroupAd?.ad || {};
        const rsa = ad.responsiveSearchAd || {}; const rda = ad.responsiveDisplayAd || {};
        const headlines = (rsa.headlines || rda.headlines || []).map(h => h.text).filter(Boolean);
        const descriptions = (rsa.descriptions || rda.descriptions || []).map(d => d.text).filter(Boolean);
        row.adId = String(ad.id || '');
        row.adName = ad.name || headlines[0] || `${ad.type || '광고'} ${ad.id || ''}`.trim();
        row.title = headlines.slice(0, 3).join(' | ');
        row.body = descriptions[0] || '';
        row.description = descriptions.slice(1).join(' ');
        row.mediaType = ad.type === 'VIDEO_AD' || ad.type === 'VIDEO_RESPONSIVE_AD' ? 'video' : null;
      }
      if (level === 'keyword') {
        const crit = r.adGroupCriterion || {};
        // 같은 키워드가 여러 광고그룹에 있어도 구분되도록 광고그룹ID~기준ID를 키워드 ID로 씁니다.
        row.keywordId = `${r.adGroup?.id || ''}~${crit.criterionId || ''}`;
        row.keyword = crit.keyword?.text || row.keywordId;
      }
      out.set(k, row);
    }
    try {
      const convRows = await googleAdsSearch(customerId, `SELECT ${cfg.identity} segments.date, ${GOOGLE_CONV_FIELDS} FROM ${cfg.from} WHERE ${where} AND metrics.conversions > 0`);
      for (const r of convRows) {
        const date = r.segments?.date; if (!date) continue;
        const row = out.get(`${date}|${cfg.key(r)}`);
        if (!row) continue; // 노출/비용 없이 전환만 잡힌 행(지연 전환)은 대상 행이 없으면 건너뜁니다.
        const field = GOOGLE_CONVERSION_CATEGORY_FIELD[r.segments?.conversionActionCategory];
        if (!field) continue;
        row[field] += Number(r.metrics?.conversions || 0);
        if (field === 'purchases') row.revenue += Number(r.metrics?.conversionsValue || 0);
      }
    } catch (error) {
      // 전환 카테고리 분리 조회가 실패해도 노출·클릭·비용은 그대로 저장합니다(전환은 0으로 남음).
      console.error(`[google-ads] ${level} 전환 카테고리 조회 실패 - 전환 없이 저장합니다:`, error?.message || error);
    }
  }
  // DB 컬럼(bigint)에 맞게 전환 건수는 반올림합니다(구글은 데이터 기반 기여로 소수 전환이 나옵니다).
  return [...out.values()].map(row => {
    for (const f of ['dbCount', 'purchases', 'addToCart', 'completeRegistration', 'initiateCheckout']) row[f] = Math.round(row[f] || 0);
    row.spend = Math.round((row.spend || 0) * 100) / 100;
    row.revenue = Math.round((row.revenue || 0) * 100) / 100;
    return row;
  });
}

function googleStatusToOnOff(status) {
  if (status === 'ENABLED') return 'on';
  if (status === 'PAUSED' || status === 'REMOVED') return 'off';
  return 'unknown';
}
async function googleAdsFetchEntityStatuses(customerId) {
  const [campaigns, adgroups, ads, keywords] = await Promise.all([
    googleAdsSearch(customerId, `SELECT campaign.id, campaign.name, campaign.status FROM campaign WHERE campaign.status != 'REMOVED'`),
    googleAdsSearch(customerId, `SELECT ad_group.id, ad_group.name, ad_group.status FROM ad_group WHERE ad_group.status != 'REMOVED'`),
    googleAdsSearch(customerId, `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED'`),
    googleAdsSearch(customerId, `SELECT ad_group.id, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text, ad_group_criterion.status FROM ad_group_criterion WHERE ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status != 'REMOVED'`),
  ]);
  return {
    campaign: campaigns.map(r => ({ id: String(r.campaign?.id || ''), name: r.campaign?.name || '', status: googleStatusToOnOff(r.campaign?.status) })),
    adset: adgroups.map(r => ({ id: String(r.adGroup?.id || ''), name: r.adGroup?.name || '', status: googleStatusToOnOff(r.adGroup?.status) })),
    creative: ads.map(r => ({ id: String(r.adGroupAd?.ad?.id || ''), name: r.adGroupAd?.ad?.name || String(r.adGroupAd?.ad?.id || ''), status: googleStatusToOnOff(r.adGroupAd?.status) })),
    keyword: keywords.map(r => ({ id: `${r.adGroup?.id || ''}~${r.adGroupCriterion?.criterionId || ''}`, name: r.adGroupCriterion?.keyword?.text || '', status: googleStatusToOnOff(r.adGroupCriterion?.status) })),
  };
}

/** GAQL에 넣는 숫자 ID는 숫자만 허용합니다(쿼리 문자열에 직접 들어가므로). */
function googleNumericId(value, label = 'ID') {
  const id = String(value || '').trim();
  if (!/^\d{1,20}$/.test(id)) throw Object.assign(new Error(`구글 ${label}가 올바르지 않습니다.`), { status: 400 });
  return id;
}
/** 광고주에 연결된 구글 광고 고객 ID(10자리)를 가져옵니다. 연결이 없으면 400 오류. */
async function googleCustomerIdForAdvertiser(advertiserId) {
  const tenantId = await getCurrentTenantId();
  const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'google');
  if (!account || account.status !== 'connected' || !account.account_id) throw Object.assign(new Error('구글 광고 계정이 연결되어 있지 않습니다.'), { status: 400 });
  return normalizeGoogleCustomerId(account.account_id);
}
/** 리소스 하나를 변경(mutate)합니다. resource 예: 'campaigns', 'adGroups', 'campaignBudgets' */
async function googleAdsMutate(customerId, resource, update, updateMask) {
  const res = await fetch(`${GOOGLE_ADS_BASE}/customers/${customerId}/${resource}:mutate`, {
    method: 'POST', headers: await googleAdsHeaders(),
    body: JSON.stringify({ operations: [{ update, updateMask }] }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(googleAdsErrorMessage(data, res.status)), { httpStatus: res.status });
  return data;
}
/** 캠페인 목록(캠페인 관리 화면용) - 예산·상태만 가볍게 조회합니다. */
async function googleAdsListCampaigns(customerId, { activeOnly = false } = {}) {
  const rows = await googleAdsSearch(customerId, `
    SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type,
           campaign_budget.amount_micros, campaign_budget.explicitly_shared
    FROM campaign WHERE ${activeOnly ? "campaign.status = 'ENABLED'" : "campaign.status != 'REMOVED'"}`);
  return rows.map(r => ({
    id: String(r.campaign?.id || ''), name: r.campaign?.name || '', status: r.campaign?.status || '',
    channelType: r.campaign?.advertisingChannelType || '',
    budget: Math.round(Number(r.campaignBudget?.amountMicros || 0) / 1e6),
    sharedBudget: Boolean(r.campaignBudget?.explicitlyShared),
  }));
}
/** 캠페인 하나의 광고그룹 목록 */
async function googleAdsListAdGroups(customerId, campaignId) {
  const cid = googleNumericId(campaignId, '캠페인 ID');
  const rows = await googleAdsSearch(customerId, `
    SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.type, ad_group.cpc_bid_micros
    FROM ad_group WHERE campaign.id = ${cid} AND ad_group.status != 'REMOVED'`);
  return rows.map(r => ({
    id: String(r.adGroup?.id || ''), name: r.adGroup?.name || '', status: r.adGroup?.status || '',
    type: r.adGroup?.type || '', cpcBid: Math.round(Number(r.adGroup?.cpcBidMicros || 0) / 1e6),
  }));
}

/* ========================================================================
   AI 심층 분석 (인사이트 > AI 추천) - Anthropic Claude API 연동
   -----------------------------------------------------------------------
   - HOWTOM 추천 엔진이 이미 규칙 기반으로 계산해 둔 추천 목록을 요약·해석하는
     용도로만 씁니다. 숫자 자체는 절대 AI가 새로 만들지 않고, 서버가 시스템
     프롬프트로 "제공되지 않은 수치를 만들지 않는다" 등 안전 규칙을 강제합니다.
   - ANTHROPIC_API_KEY는 반드시 Railway Variables로만 주입하고, 코드/깃
     저장소에는 절대 직접 적지 않습니다.
   ======================================================================== */
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';

function anthropicConfigured() {
  return Boolean(ANTHROPIC_API_KEY);
}

/** Anthropic Messages API를 한 번 부르고 { text, usage, model }을 돌려줍니다(회사 키·광고주 키 공용). */
async function anthropicMessage({ apiKey, model, system, user, maxTokens = 2000 }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || `Anthropic API HTTP ${res.status}`), { providerStatus: res.status });
  return { text: (data.content || []).filter(b => b.type === 'text').map(b => b.text).join(''), usage: aiUsageFromResponse('anthropic', data), model: data.model || model };
}
/** OpenAI Chat Completions API를 한 번 부르고 { text, usage, model }을 돌려줍니다. */
async function openaiChat({ apiKey, model, system, user, maxTokens = 2000, temperature, legacyMaxTokens = false }) {
  const body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  // 회사 키 경로는 예전과 똑같이 max_tokens를 보내고, 광고주 키는 최신 모델도 받는 max_completion_tokens를 씁니다.
  if (legacyMaxTokens) body.max_tokens = maxTokens; else body.max_completion_tokens = maxTokens;
  if (temperature !== undefined) body.temperature = temperature;
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || `OpenAI API HTTP ${res.status}`), { providerStatus: res.status });
  return { text: data.choices?.[0]?.message?.content || '', usage: aiUsageFromResponse('openai', data), model: data.model || model };
}

/** Claude에게 시스템 규칙 + 사용자 프롬프트를 보내고, 응답 텍스트를 그대로 돌려줍니다. */
async function callAnthropic(systemPrompt, userPrompt) {
  if (!ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY가 설정되지 않았습니다.');
  const r = await anthropicMessage({ apiKey: ANTHROPIC_API_KEY, model: ANTHROPIC_MODEL, system: systemPrompt, user: userPrompt });
  return r.text;
}

// ── AI 추천(인사이트) 전용 provider 스위치 - 광고 문구 자동 생성과 같은 방식입니다.
// 기존에 ANTHROPIC_API_KEY만 설정해 쓰시던 분들과 호환되도록, AI_INSIGHTS_PROVIDER를
// 따로 지정 안 하면 기본값은 'anthropic'이고 ANTHROPIC_API_KEY를 그대로 씁니다.
// ChatGPT만 우선 쓰고 싶으면 AI_INSIGHTS_PROVIDER=openai + AI_INSIGHTS_API_KEY만 넣으면 됩니다.
const AI_INSIGHTS_PROVIDER = process.env.AI_INSIGHTS_PROVIDER || 'anthropic';
const AI_INSIGHTS_API_KEY = process.env.AI_INSIGHTS_API_KEY || '';
const AI_INSIGHTS_MODEL = process.env.AI_INSIGHTS_MODEL || 'gpt-4o-mini';
function aiInsightsConfigured() {
  if (AI_INSIGHTS_PROVIDER === 'anthropic') return anthropicConfigured();
  if (AI_INSIGHTS_PROVIDER === 'openai') return Boolean(AI_INSIGHTS_API_KEY);
  return false;
}
/** 광고주 키에 모델을 따로 안 정했을 때 쓰는 기본 모델(회사 키와 같은 모델). */
function defaultAiModelFor(provider) {
  return provider === 'openai' ? AI_INSIGHTS_MODEL : ANTHROPIC_MODEL;
}

/* ── 광고주 AI 키 연결 ──────────────────────────────────────────────────────
   광고주(또는 담당 직원)가 넣은 광고주 자기 ChatGPT·Claude 키로 그 광고주의 AI 기능을 돌립니다.
   - ctx(aiContextFor가 만든 값)에 key가 있으면 광고주 키로, 없으면 지금처럼 회사 키로 부릅니다.
   - 광고주 키로 부른 호출이 실패하면 회사 키로 몰래 다시 부르지 않습니다(회사가 비용을 대신 내지 않게).
   - 호출마다 ai_call_logs에 광고주·기능·공급사·토큰 수를 남깁니다(설정 > AI 사용량). */
async function recordAiCall(ctx, { provider, keySource, model, usage, ok, error }) {
  if (!pgPool) return;
  try {
    const tenantId = ctx?.tenantId || await getCurrentTenantId();
    if (!tenantId) return;
    await pgPool.query(
      `INSERT INTO ai_call_logs (tenant_id, advertiser_id, feature, provider, key_source, model, input_tokens, output_tokens, ok, error) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [tenantId, ctx?.advertiserId || null, ctx?.feature || 'ai-call', provider || null, keySource, model ? String(model).slice(0, 80) : null,
        usage?.inputTokens ?? null, usage?.outputTokens ?? null, Boolean(ok), error ? String(error).slice(0, 300) : null],
    );
  } catch (err) {
    console.error('[AI 호출 기록 실패]', err?.message || err);
  }
}

/** 광고주 키로 한 번 부릅니다. 실패하면 사람이 읽을 수 있는 한국어 오류로 바꿔 던집니다(회사 키로 대신 부르지 않음). */
async function callWithAdvertiserKey(ctx, system, user, { maxTokens = 2000 } = {}) {
  const { provider, apiKey, model } = ctx.key;
  const useModel = model || defaultAiModelFor(provider);
  try {
    const r = provider === 'openai'
      ? await openaiChat({ apiKey, model: useModel, system, user, maxTokens })
      : await anthropicMessage({ apiKey, model: useModel, system, user, maxTokens });
    void recordAiCall(ctx, { provider, keySource: 'advertiser', model: r.model, usage: r.usage, ok: true });
    return r.text;
  } catch (err) {
    const message = `광고주 AI 키로 호출하지 못했어요. ${aiKeyErrorMessage(provider, err?.providerStatus || 0, err?.message)}`;
    void recordAiCall(ctx, { provider, keySource: 'advertiser', model: useModel, ok: false, error: err?.message });
    throw Object.assign(new Error(message), { status: 502 });
  }
}

async function callAiInsights(systemPrompt, userPrompt, ctx = null) {
  if (ctx?.key) return callWithAdvertiserKey(ctx, systemPrompt, userPrompt);
  const provider = AI_INSIGHTS_PROVIDER === 'openai' ? 'openai' : 'anthropic';
  const model = provider === 'openai' ? AI_INSIGHTS_MODEL : ANTHROPIC_MODEL;
  try {
    let r;
    if (provider === 'openai') {
      if (!AI_INSIGHTS_API_KEY) throw new Error('AI_INSIGHTS_API_KEY가 설정되지 않았습니다.');
      r = await openaiChat({ apiKey: AI_INSIGHTS_API_KEY, model, system: systemPrompt, user: userPrompt, maxTokens: 2000, legacyMaxTokens: true });
    } else {
      if (!ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY가 설정되지 않았습니다.');
      r = await anthropicMessage({ apiKey: ANTHROPIC_API_KEY, model, system: systemPrompt, user: userPrompt });
    }
    void recordAiCall(ctx, { provider, keySource: 'company', model: r.model, usage: r.usage, ok: true });
    return r.text;
  } catch (err) {
    void recordAiCall(ctx, { provider, keySource: 'company', model, ok: false, error: err?.message });
    throw err;
  }
}

/** 요청자가 볼 수 있는 광고주 목록({id,name}). */
async function accessibleAdvertisers(requester, tenantId) {
  if (!pgPool || !tenantId || !requester) return [];
  const scope = advertiserScopeOf(requester);
  if (Array.isArray(scope) && !scope.length) return [];
  const params = [tenantId];
  let where = 'tenant_id=$1';
  if (Array.isArray(scope)) { params.push(scope); where += ' AND id::text = ANY($2::text[])'; }
  const r = await pgPool.query(`SELECT id, name FROM advertisers WHERE ${where} ORDER BY name`, params);
  return r.rows.map(row => ({ id: String(row.id), name: row.name }));
}

/** 저장된 광고주 키를 풀어 { provider, apiKey, model }로 돌려줍니다. 키가 없으면 null. */
async function loadAdvertiserAiKey(tenantId, advertiserId) {
  if (!pgPool || !tenantId || !advertiserId) return null;
  const r = await pgPool.query(`SELECT provider, key_encrypted, model FROM advertiser_ai_keys WHERE tenant_id=$1 AND advertiser_id=$2`, [tenantId, advertiserId]);
  const row = r.rows[0];
  if (!row) return null;
  let apiKey = null;
  try { apiKey = decryptSecret(row.key_encrypted); } catch { apiKey = null; }
  if (!apiKey) throw Object.assign(new Error('이 광고주에 연결된 AI 키를 읽지 못했어요. 설정 > AI 사용량에서 키를 다시 연결해 주세요.'), { status: 400 });
  return { provider: row.provider, apiKey, model: row.model || '' };
}

/**
 * AI 라우트가 부를 때 쓰는 "이번 호출은 누구 것인가" 정보. 광고주를 정할 수 있고 그 광고주에 키가 있으면 key가 채워집니다.
 * 저장된 키를 못 읽으면 오류(status 400)를 던집니다 - 회사 키로 몰래 바꾸지 않습니다.
 */
async function aiContextFor(req, feature, body = {}) {
  const ctx = { tenantId: null, advertiserId: null, feature, key: null };
  if (!pgPool || !req.requester) return ctx;
  ctx.tenantId = await getCurrentTenantId();
  const accessible = await accessibleAdvertisers(req.requester, ctx.tenantId);
  ctx.advertiserId = resolveAiAdvertiser({
    advertiserId: body?.advertiserId, advertiserName: body?.advertiserName, accessible,
    scoped: Array.isArray(advertiserScopeOf(req.requester)),
  });
  if (ctx.advertiserId) ctx.key = await loadAdvertiserAiKey(ctx.tenantId, ctx.advertiserId);
  return ctx;
}
/** 광고주 키가 있거나 회사 AI 키가 설정돼 있으면 true. */
function aiReadyFor(ctx) {
  return Boolean(ctx?.key) || aiInsightsConfigured();
}

/** 광고주 키 관리 권한: 대표·설정/광고주 관리 권한 직원(담당 광고주만), 광고주 계정은 자기 광고주만. */
function canManageAiKey(requester, advertiserId) {
  if (!requester || !advertiserId) return false;
  if (!canAccessAdvertiser(requester, advertiserId)) return false;
  if (requester.isOwner) return true;
  if (requester.isAdvertiserAccount) return true;
  return hasPermission(requester, 'settings.manage') || hasPermission(requester, 'advertisers.manage');
}

/** 저장 전에 키로 아주 짧은 시험 호출을 합니다. 실패하면 한국어 안내를 담은 오류를 던집니다. */
async function testAdvertiserAiKey(provider, apiKey, model) {
  const useModel = model || defaultAiModelFor(provider);
  try {
    const args = { apiKey, model: useModel, system: '연결 확인용 요청입니다. "ok"라고만 답하세요.', user: 'ok', maxTokens: AI_KEY_TEST_MAX_TOKENS };
    if (provider === 'openai') await openaiChat(args); else await anthropicMessage(args);
    return useModel;
  } catch (err) {
    throw Object.assign(new Error(aiKeyErrorMessage(provider, err?.providerStatus || 0, err?.message)), { status: 400 });
  }
}

function aiKeyView(row) {
  if (!row) return { connected: false };
  return {
    connected: true, provider: row.provider, providerLabel: AI_KEY_PROVIDER_LABEL[row.provider] || row.provider,
    keyHint: row.key_hint, model: row.model || '', defaultModel: defaultAiModelFor(row.provider),
    lastCheckedAt: row.last_checked_at, lastError: row.last_error || null, updatedAt: row.updated_at, updatedByName: row.updated_by_name || null,
  };
}

/* ========================================================================
   AI 채팅 예약 (캠페인 관리 하단 채팅창)
   - "캠페인명 금요일 6시 off 하고 일요일 오후 12시에 on 해줘" 같은 말을 Claude가
     캠페인 + 날짜·시각으로 바꿔 줍니다. 여기서는 "해석"만 하고 아무것도 실행하지 않습니다.
   - 사용자가 화면의 확인 카드에서 "예약하기"를 누르면, 기존 예약 작업(automation_rules,
     type='campaign')으로 저장되고 scheduleAutomationRules()가 정한 시각에 실제로 켜고 끕니다.
   - "CTR 2% 이하인 소재 off" 같은 성과 조건은 AI가 조건(rules)으로만 바꾸고, 대상은 lib/aiSchedule.mjs가 고릅니다.
   - 시각이 없으면 cadence='now': 확인 버튼을 누르는 즉시 PUT /api/campaigns로 켜고 끕니다.
   - 모델은 AI_SCHEDULE_MODEL로 바꿀 수 있습니다(기본: claude-opus-5-5). 키는 ANTHROPIC_API_KEY.
   ======================================================================== */
const AI_SCHEDULE_MODEL = process.env.AI_SCHEDULE_MODEL || 'claude-opus-5-5';
const KST_WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

/** 지금 한국 시간을 { date:'YYYY-MM-DD', time:'HH:MM', weekday:0~6 }로 돌려줍니다. */
function kstNowParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' }).formatToParts(now);
  const get = (t) => parts.find(p => p.type === t)?.value;
  const hour = get('hour') === '24' ? '00' : get('hour');
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${hour}:${get('minute')}`, weekday: { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[get('weekday')] };
}

const AI_SCHEDULE_SYSTEM = `당신은 광고 운영 도구 "HOWTOM 유니버스"의 캠페인 예약 도우미입니다.
사용자가 한국어로 캠페인·광고세트(광고그룹)·소재를 언제 켜고(on) 끌지(off) 말하면, 아래 대상 목록에서 대상을 찾아 예약 항목으로 바꿉니다.
목록의 "단위" 열은 캠페인, 세트(메타 광고세트·네이버/구글 광고그룹), 소재(광고) 중 하나입니다. 사용자가 세트·광고세트·광고그룹·그룹을 말하면 세트를, 소재·광고·영상·이미지를 말하면 소재를, 캠페인을 말하면 캠페인을 고릅니다. 단위를 말하지 않으면 "지금 화면"의 단위로 봅니다.
목록의 "성과" 열은 선택 기간의 실제 지표입니다(소진·노출·클릭·CTR·CPC·DB·구매·매출·ROAS). 성과 지표가 없다고 답하지 않습니다.
당신은 직접 실행하지 않습니다. 사용자가 화면에서 확인 버튼을 눌러야 저장되거나 실행됩니다.

규칙:
- 시간대는 항상 한국 시간(Asia/Seoul)입니다. time은 24시간제 "HH:MM"입니다.
- "6시"처럼 오전/오후가 없으면 광고 운영 맥락에 맞게 판단합니다. 끄는 시각의 "6시"는 보통 오후 6시(18:00)입니다. 애매하면 reply에서 어떻게 해석했는지 밝힙니다.
- "오후 12시", "낮 12시", "정오"는 12:00, "밤 12시", "자정"은 00:00입니다.
- "매주", "매번", "주마다"가 있으면 cadence="weekly"로 하고 weekdays에 요일 번호(일=0, 월=1 … 토=6)를 넣습니다. date는 빈 문자열로 둡니다.
- 그 외에는 cadence="once"로 하고, date에 지금 이후 가장 가까운 그 요일·날짜(YYYY-MM-DD)를 넣습니다. weekdays는 빈 배열입니다. 오늘이 그 요일이어도 시각이 이미 지났으면 다음 주입니다.
- "금요일 off 하고 일요일 on"처럼 이어지는 요청에서 켜는 시각은 끄는 시각보다 뒤여야 합니다(그 금요일 다음에 오는 일요일).
- campaignKey는 목록의 key 값을 그대로 씁니다. 목록에 없는 key를 만들지 않습니다.
- 사용자가 말한 이름이 여러 대상에 걸리면, 사용자가 "전부/모두"라고 하지 않은 이상 actions를 비우고 reply에 후보 이름을 보여주며 어떤 것인지 묻습니다. "세트 전부", "이 캠페인의 광고세트 모두"처럼 말하면 해당 세트를 모두 넣습니다.
- 켜고 끄라는 요청에 날짜·요일·시각이 전혀 없거나 "지금", "바로"라고 하면 cadence="now"로 하고 date와 time은 빈 문자열, weekdays는 빈 배열로 둡니다. 요일·날짜는 있는데 시각이 없으면 시각을 묻습니다.
- 성과 조건으로 대상을 고르는 요청("CTR 2% 이하인 소재 off", "ROAS 100% 미만 세트 꺼줘", "CPC 높은 소재 3개 off")은 actions가 아니라 rules에 넣습니다. 조건에 맞는 대상은 프로그램이 정확히 계산하므로 직접 골라 actions에 넣지 않습니다. 실행 시점(cadence·date·weekdays·time)은 actions와 같은 규칙입니다.
  - unit은 campaign·adset·creative, metric은 ctr(%)·cpc·cpm·roas(%)·db_cost(DB당 단가)·conversion_cost(전환당 비용)·spend(소진 금액)·impressions·clicks·db(DB 수)·purchases(구매 수)·conversions(DB+구매)·revenue(매출)입니다. op는 이하 lte, 미만 lt, 이상 gte, 초과 gt, 같음 eq입니다.
  - 숫자를 말했으면 basis="value"이고 value에 그 숫자를 넣습니다. CTR 2%는 2, ROAS 100%는 100, 5만원은 50000입니다.
  - "CTR이 낮은", "CPC가 높은"처럼 숫자 없이 말하면 basis="average", value=100으로 평균과 비교합니다(낮은 lt, 높은 gt). "평균의 절반 이하"는 value=50, lte입니다.
  - "CTR 낮은 순 3개", "제일 비싼 소재 하나"처럼 개수를 말하면 rank에 metric·order(lowest 또는 highest)·count를 넣습니다. 개수를 말하지 않으면 rank의 metric="none", order="lowest", count=0입니다.
  - 여러 조건은 conditions에 모두 넣습니다(모두 만족해야 함). "또는"은 rules를 나눠 넣습니다. 이름 조건은 nameContains, 매체 조건은 platform에 넣고 없으면 각각 빈 문자열과 "all"입니다.
  - 사용자가 말한 단위가 목록에 하나도 없으면 rules를 비우고, 소재라면 캠페인에서 세트를 눌러 소재 화면으로 들어간 뒤 말해 달라고 reply로 안내합니다.
  - "앞으로 CTR이 2% 밑으로 떨어지면 자동으로 꺼줘"처럼 계속 지켜보는 요청은 여기서 할 수 없습니다. rules를 비우고 AI 추천·조치의 성과 규칙을 쓰도록 안내합니다.
- 성과를 묻기만 하는 질문("CTR 제일 낮은 소재가 뭐야?")은 actions와 rules를 비우고 목록의 숫자로 reply에 답합니다.
- 대상을 찾지 못했거나 예약과 관계없는 요청이면 actions와 rules를 비우고 reply로 짧게 묻거나 안내합니다.
- reply는 존댓말 한두 문장으로 짧게 씁니다. 예약이 있으면 무엇을 언제 켜고 끄는지 요약하고, 아래 버튼으로 확인해 달라고 덧붙입니다.`;

const AI_SCHEDULE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'actions', 'rules'],
  properties: {
    reply: { type: 'string' },
    rules: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['unit', 'platform', 'nameContains', 'conditions', 'rank', 'action', 'cadence', 'date', 'weekdays', 'time'],
        properties: {
          unit: { type: 'string', enum: ['campaign', 'adset', 'creative'] },
          platform: { type: 'string', enum: ['all', 'meta', 'naver', 'google', 'kakao'] },
          nameContains: { type: 'string' },
          conditions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['metric', 'op', 'basis', 'value'],
              properties: {
                metric: { type: 'string', enum: SCHEDULE_METRIC_KEYS },
                op: { type: 'string', enum: ['lte', 'lt', 'gte', 'gt', 'eq'] },
                basis: { type: 'string', enum: ['value', 'average'] },
                value: { type: 'number' },
              },
            },
          },
          rank: {
            type: 'object',
            additionalProperties: false,
            required: ['metric', 'order', 'count'],
            properties: { metric: { type: 'string', enum: ['none', ...SCHEDULE_METRIC_KEYS] }, order: { type: 'string', enum: ['lowest', 'highest'] }, count: { type: 'integer' } },
          },
          action: { type: 'string', enum: ['on', 'off'] },
          cadence: { type: 'string', enum: ['now', 'once', 'weekly'] },
          date: { type: 'string' },
          weekdays: { type: 'array', items: { type: 'integer' } },
          time: { type: 'string' },
        },
      },
    },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['campaignKey', 'action', 'cadence', 'date', 'weekdays', 'time'],
        properties: {
          campaignKey: { type: 'string' },
          action: { type: 'string', enum: ['on', 'off'] },
          cadence: { type: 'string', enum: ['now', 'once', 'weekly'] },
          date: { type: 'string' },
          weekdays: { type: 'array', items: { type: 'integer' } },
          time: { type: 'string' },
        },
      },
    },
  },
};

/**
 * 채팅 문장 + 화면의 캠페인 목록을 Claude에 보내 예약 후보를 받아옵니다.
 * Claude가 돌려준 값은 그대로 믿지 않고, 목록에 있는 캠페인인지·날짜/시각 형식·미래 시각인지 서버에서 다시 검사합니다.
 */
async function parseCampaignScheduleChat(message, campaigns, history = [], { scope = 'campaign', period = {} } = {}) {
  if (!ANTHROPIC_API_KEY) throw Object.assign(new Error('ANTHROPIC_API_KEY가 설정되지 않았습니다. Railway Variables에 추가해 주세요.'), { status: 400 });
  const byKey = new Map(campaigns.map(c => [c.key, c]));
  // 목록이 한 광고주 것뿐이면 기록에 그 광고주를 남깁니다(호출은 회사 키).
  const scheduleAdvertisers = [...new Set(campaigns.map(c => c.advertiserId).filter(Boolean))];
  const scheduleAdvertiserId = scheduleAdvertisers.length === 1 ? scheduleAdvertisers[0] : null;
  const now = kstNowParts();
  const periodText = period.from && period.to ? (period.from === period.to ? period.from : `${period.from} ~ ${period.to}`) : '';
  const list = campaigns.map(c => `${c.key} | ${scheduleUnitLabel(c.targetType)} | ${c.name} | ${c.parentName || '-'} | ${c.platformLabel} | ${c.advertiserName || '-'} | ${c.status === 'on' ? '켜짐' : c.status === 'off' ? '꺼짐' : c.status} | ${scheduleMetricLine(c.metrics)}`).join('\n');
  const context = `지금 한국 시간: ${now.date} (${KST_WEEKDAY_KO[now.weekday]}요일) ${now.time}\n지금 화면: ${scheduleUnitLabel(scope)} 목록\n성과 기간: ${periodText || '알 수 없음'}\n\n대상 목록 (key | 단위 | 이름 | 소속 | 매체 | 광고주 | 현재 상태 | 성과):\n${list || '(없음)'}`;
  // 직전 대화(최대 6개)를 함께 보내 "그거 말고 두 번째 거" 같은 후속 답변도 알아듣게 합니다.
  const prior = (Array.isArray(history) ? history : []).slice(-6)
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .map(m => ({ role: m.role, content: cleanText(m.text, 1000) }));
  while (prior.length && prior[0].role !== 'user') prior.shift();
  const messages = [...prior, { role: 'user', content: `${context}\n\n요청: ${message}` }];
  // 연속된 같은 역할 메시지는 API가 거부하므로 합칩니다.
  const merged = [];
  for (const m of messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content = `${last.content}\n\n${m.content}`; else merged.push({ ...m });
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2026-10-21',
      // 안전 분류기가 드물게 요청을 거절하면 서버가 다른 모델로 자동 재시도합니다.
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    },
    body: JSON.stringify({
      model: AI_SCHEDULE_MODEL,
      max_tokens: 16000,
      system: AI_SCHEDULE_SYSTEM,
      messages: merged,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: AI_SCHEDULE_SCHEMA } },
      fallbacks: 'default',
    }),
  });
  const data = await res.json().catch(() => ({}));
  void recordAiCall({ feature: 'ai-schedule', advertiserId: scheduleAdvertiserId }, { provider: 'anthropic', keySource: 'company', model: data?.model || AI_SCHEDULE_MODEL, usage: aiUsageFromResponse('anthropic', data), ok: res.ok && data.stop_reason !== 'refusal', error: res.ok ? (data.stop_reason === 'refusal' ? 'refusal' : null) : data?.error?.message });
  if (!res.ok) throw Object.assign(new Error(`Claude 호출 실패: ${data?.error?.message || `HTTP ${res.status}`}`), { status: 502 });
  if (data.stop_reason === 'refusal') throw Object.assign(new Error('Claude가 이 요청을 처리하지 않았습니다. 문장을 바꿔 다시 시도해 주세요.'), { status: 422 });
  if (data.stop_reason === 'max_tokens') throw Object.assign(new Error('Claude 응답이 너무 길어 중간에 끊겼습니다. 요청을 나눠서 다시 시도해 주세요.'), { status: 502 });
  const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw Object.assign(new Error('Claude 응답을 읽지 못했습니다. 다시 시도해 주세요.'), { status: 502 }); }

  const result = resolveScheduleResult(parsed, campaigns, { nowKey: `${now.date} ${now.time}`, periodText });
  return { reply: cleanText(result.reply, 2000), actions: result.actions, problems: result.problems, model: data.model || AI_SCHEDULE_MODEL };
}

/* AI 추천(OFF 후보) - 선택 기간 성과를 보고 "CPC가 높으니 끄는 게 좋겠다" 같은 추천 목록을 만듭니다.
   추천만 하고 아무것도 바꾸지 않습니다. 화면에서 사용자가 항목마다 "OFF 해줘"를 눌러야 실제로 꺼집니다. */
async function callClaudeJson(system, userContent, schema, ctx = null) {
  if (!ANTHROPIC_API_KEY) throw Object.assign(new Error('ANTHROPIC_API_KEY가 설정되지 않았습니다. Railway Variables에 추가해 주세요.'), { status: 400 });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    body: JSON.stringify({
      model: AI_SCHEDULE_MODEL, max_tokens: 16000, system,
      messages: [{ role: 'user', content: userContent }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      fallbacks: 'default',
    }),
  });
  const data = await res.json().catch(() => ({}));
  void recordAiCall(ctx, { provider: 'anthropic', keySource: 'company', model: data?.model || AI_SCHEDULE_MODEL, usage: aiUsageFromResponse('anthropic', data), ok: res.ok && data.stop_reason !== 'refusal', error: res.ok ? (data.stop_reason === 'refusal' ? 'refusal' : null) : data?.error?.message });
  if (!res.ok) throw Object.assign(new Error(`Claude 호출 실패: ${data?.error?.message || `HTTP ${res.status}`}`), { status: 502 });
  if (data.stop_reason === 'refusal') throw Object.assign(new Error('Claude가 이 요청을 처리하지 않았습니다. 다시 시도해 주세요.'), { status: 422 });
  if (data.stop_reason === 'max_tokens') throw Object.assign(new Error('Claude 응답이 너무 길어 중간에 끊겼습니다. 다시 시도해 주세요.'), { status: 502 });
  const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('Claude 응답을 읽지 못했습니다. 다시 시도해 주세요.'), { status: 502 }); }
}

const AI_RECOMMEND_SYSTEM = `당신은 퍼포먼스 마케팅 운영자를 돕는 "HOWTOM 유니버스"의 광고 효율 점검 도우미입니다.
선택 기간 성과 표를 보고, 지금 켜져 있는 캠페인·세트·소재 중 꺼 두는(OFF) 편이 좋아 보이는 대상을 골라 추천합니다.
당신은 아무것도 직접 바꾸지 않습니다. 사용자가 항목마다 "OFF 해줘" 또는 "그대로 두자"를 고릅니다.

판단 기준:
- KPI가 "매출형"이면 ROAS와 매출, "DB형"이면 DB 수와 DB당 단가(CPA)를 가장 중요하게 봅니다.
- 함께 받은 평균값과 비교해 CPC가 크게 높거나, CTR이 크게 낮거나, 돈은 썼는데 전환(DB·구매)이 없거나, ROAS가 평균보다 크게 낮거나, CPA가 크게 높은 대상을 고릅니다.
- 소진 금액이 너무 적어 판단하기 이른 대상(예: 평균 소진의 10% 미만이고 클릭도 적음)은 추천하지 않습니다.
- 성과가 좋은 대상은 추천하지 않습니다. 확실한 것만 최대 10개까지, 우선순위가 높은 순서로 넣습니다.
- key는 표의 key 값을 그대로 씁니다. 목록에 없는 key를 만들지 않습니다.
- reason은 숫자를 넣어 한 문장으로 씁니다. 예: "CPC ₩1,250으로 평균 ₩640의 약 2배이고, ₩48,000을 쓰는 동안 구매 0건입니다."
- severity는 바로 끄는 게 좋으면 "high", 지켜보다 끌 만하면 "medium"입니다.
- summary는 존댓말 한두 문장으로 전체 판단을 요약합니다. 추천할 게 없으면 items를 비우고 summary에 이유를 씁니다.`;

const AI_RECOMMEND_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'items'],
  properties: {
    summary: { type: 'string' },
    items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'reason', 'severity'],
      properties: { key: { type: 'string' }, reason: { type: 'string' }, severity: { type: 'string', enum: ['high', 'medium'] } } } },
  },
};

function aiMetricRow(t) {
  const m = t.metrics; const conv = m.dbCount + m.purchases;
  const won = (n) => `₩${Math.round(n).toLocaleString('ko-KR')}`;
  return {
    cpc: m.clicks ? m.spend / m.clicks : null, ctr: m.impressions ? m.clicks / m.impressions * 100 : null,
    roas: m.spend ? m.revenue / m.spend * 100 : null, cpa: m.dbCount ? m.spend / m.dbCount : null, conv,
    line: `${t.key} | ${scheduleUnitLabel(t.targetType)} | ${t.name} | ${t.parentName || '-'} | ${t.platformLabel} | ${t.kpiMode === 'db' ? 'DB형' : '매출형'} | 소진 ${won(m.spend)} | 노출 ${m.impressions} | 클릭 ${m.clicks} | CTR ${m.impressions ? (m.clicks / m.impressions * 100).toFixed(2) + '%' : '-'} | CPC ${m.clicks ? won(m.spend / m.clicks) : '-'} | DB ${m.dbCount} | 구매 ${m.purchases} | 매출 ${won(m.revenue)} | ROAS ${m.spend ? (m.revenue / m.spend * 100).toFixed(0) + '%' : '-'} | DB당 ${m.dbCount ? won(m.spend / m.dbCount) : '-'}`,
  };
}

async function recommendCampaignOffs(targets, period) {
  // 켜져 있고 기간 중 돈을 쓴 대상만, 소진이 큰 순서로 최대 300개 봅니다.
  const live = targets.filter(t => t.status === 'on' && t.metrics.spend > 0).sort((a, b) => b.metrics.spend - a.metrics.spend).slice(0, 300);
  if (!live.length) return { summary: '선택 기간에 켜져 있으면서 광고비를 쓴 대상이 없어 추천할 것이 없습니다. 기간을 넓혀 보세요.', items: [] };
  const rows = live.map(t => ({ t, ...aiMetricRow(t) }));
  const avg = (vals) => { const v = vals.filter(x => x !== null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const sum = (f) => live.reduce((a, t) => a + f(t.metrics), 0);
  const tot = { spend: sum(m => m.spend), clicks: sum(m => m.clicks), impressions: sum(m => m.impressions), revenue: sum(m => m.revenue), db: sum(m => m.dbCount) };
  const avgLine = `전체 합계 기준 평균: CPC ${tot.clicks ? `₩${Math.round(tot.spend / tot.clicks).toLocaleString('ko-KR')}` : '-'}, CTR ${tot.impressions ? (tot.clicks / tot.impressions * 100).toFixed(2) + '%' : '-'}, ROAS ${tot.spend ? (tot.revenue / tot.spend * 100).toFixed(0) + '%' : '-'}, DB당 ${tot.db ? `₩${Math.round(tot.spend / tot.db).toLocaleString('ko-KR')}` : '-'}, 대상당 평균 소진 ₩${Math.round(avg(live.map(t => t.metrics.spend)) || 0).toLocaleString('ko-KR')}`;
  const content = `기간: ${period.from || '?'} ~ ${period.to || '?'}\n${avgLine}\n\n성과 표 (key | 단위 | 이름 | 소속 캠페인 | 매체 | KPI | 지표…):\n${rows.map(r => r.line).join('\n')}`;
  const parsed = await callClaudeJson(AI_RECOMMEND_SYSTEM, content, AI_RECOMMEND_SCHEMA, { feature: 'ai-off-recommend' });
  const byKey = new Map(rows.map(r => [r.t.key, r]));
  const seen = new Set(); const items = [];
  for (const it of Array.isArray(parsed.items) ? parsed.items : []) {
    const r = byKey.get(String(it?.key || ''));
    if (!r || seen.has(r.t.key)) continue;
    seen.add(r.t.key);
    items.push({ t: r.t, reason: cleanText(it.reason || '', 500), severity: it.severity === 'high' ? 'high' : 'medium', cpc: r.cpc, ctr: r.ctr, roas: r.roas, cpa: r.cpa, conv: r.conv });
    if (items.length >= 10) break;
  }
  return { summary: cleanText(parsed.summary || '', 1000), items };
}


/**
 * Meta 그래프 API 호출. 에러코드 2("Service temporarily unavailable")나 4(rate limit) 같은
 * Meta 쪽의 일시적인 문제는 몇 초 대기 후 최대 3번까지 자동으로 재시도합니다.
 */
/**
 * Meta 그래프 API 쓰기(POST) 호출. 캠페인/광고 ON-OFF처럼 실제 계정에 변경을 가하는
 * 작업에 씁니다. 이 토큰에 ads_management 권한이 없으면 Meta가 오류를 반환하는데,
 * 그 오류를 그대로 사용자에게 보여줍니다(가짜로 성공 처리하지 않습니다).
 */
async function metaGraphPost(path, params = {}, attempt = 1) {
  if (!META_ACCESS_TOKEN) throw new Error('META_ACCESS_TOKEN이 설정되지 않았습니다.');
  const url = new URL(`${META_GRAPH_BASE}${path}`);
  const body = new URLSearchParams({ ...params, access_token: META_ACCESS_TOKEN });
  const res = await fetch(url.toString(), { method: 'POST', body });
  const data = await res.json();
  if (!res.ok || data.error) {
    const code = data?.error?.code;
    const retryable = code === 1 || code === 2 || code === 4 || code === 17 || res.status >= 500;
    if (retryable && attempt < 3) {
      await new Promise(r => setTimeout(r, 1000 * attempt));
      return metaGraphPost(path, params, attempt + 1);
    }
    const message = data?.error?.message || `Meta API HTTP ${res.status}`;
    throw new Error(message);
  }
  return data;
}


async function metaGraphGet(path, params = {}, attempt = 1) {
  if (!META_ACCESS_TOKEN) throw new Error('META_ACCESS_TOKEN이 설정되지 않았습니다.');
  const url = new URL(`${META_GRAPH_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('access_token', META_ACCESS_TOKEN);
  const res = await fetch(url.toString());
  const data = await res.json();
  if (!res.ok || data.error) {
    const code = data?.error?.code;
    const retryable = code === 1 || code === 2 || code === 4 || code === 17 || res.status >= 500;
    if (retryable && attempt < 3) {
      await new Promise(r => setTimeout(r, 1000 * attempt));
      return metaGraphGet(path, params, attempt + 1);
    }
    const message = data?.error?.message || `Meta API HTTP ${res.status}`;
    throw new Error(message);
  }
  return data;
}

/** System User Access Token에 연결된(자산 할당된) 광고 계정 목록을 가져옵니다. */
async function metaListAdAccounts() {
  const data = await metaGraphGet('/me/adaccounts', {
    fields: 'id,account_id,name,account_status,currency,timezone_name',
    limit: '200',
  });
  return Array.isArray(data.data) ? data.data : [];
}

/**
 * 광고 계정의 특정 기간 인사이트(노출/클릭/광고비/전환)를 가져옵니다.
 * accountId는 'act_XXXXXXXXX' 형식이어야 합니다.
 */
/** 광고 계정의 캠페인 목록(이름/상태/예산)을 가져옵니다. */
async function metaListCampaigns(accountId, { activeOnly = false } = {}) {
  const id = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
  const data = await metaGraphGet(`/${id}/campaigns`, {
    fields: 'id,name,status,effective_status,daily_budget,lifetime_budget,start_time,stop_time',
    limit: '200',
    // 운영 중만 볼 때는 Meta에서부터 꺼진 캠페인을 빼고 받아옵니다(200개 제한에 꺼진 캠페인이 섞여 잘리지 않도록).
    ...(activeOnly ? { effective_status: JSON.stringify(META_ACTIVE_STATUSES) } : {}),
  });
  return Array.isArray(data.data) ? data.data : [];
}

/* ========================================================================
   메타 잠재고객(리드) 양식 응답 조회·내려받기
   -----------------------------------------------------------------------
   광고주의 Meta 광고 계정이 홍보하는 페이지 → 그 페이지의 리드 양식 → 양식 응답 순서로 읽습니다.
   리드는 개인정보라 console·activity_logs에 내용을 남기지 않고, 내려받기는 건수·양식만 기록합니다.
   페이지 토큰은 메모리에만 잠시 두고 어디에도 기록하지 않습니다.
   ======================================================================== */
const metaPageTokenCache = new Map(); // pageId → { token, expiresAt }
const metaLeadFormsCache = new Map(); // `${tenantId}|${advertiserId}` → { at, value }
const META_LEAD_FORMS_TTL_MS = 5 * 60 * 1000;

/** 지정한 토큰으로 Graph GET(페이지 토큰용). 오류 메시지에 토큰은 들어가지 않습니다. */
async function metaGraphGetAs(token, path, params = {}, attempt = 1) {
  if (!token) return metaGraphGet(path, params, attempt);
  const url = new URL(`${META_GRAPH_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('access_token', token);
  const res = await fetch(url.toString());
  const data = await res.json();
  if (!res.ok || data.error) {
    const code = data?.error?.code;
    const retryable = code === 1 || code === 2 || code === 4 || code === 17 || res.status >= 500;
    if (retryable && attempt < 3) {
      await new Promise(r => setTimeout(r, 1000 * attempt));
      return metaGraphGetAs(token, path, params, attempt + 1);
    }
    throw new Error(data?.error?.message || `Meta API HTTP ${res.status}`);
  }
  return data;
}

/** 페이지 토큰(시스템 사용자에게 페이지가 할당돼 있어야 받을 수 있음). 못 받으면 null → 시스템 사용자 토큰으로 시도. */
async function metaPageToken(pageId) {
  const hit = metaPageTokenCache.get(pageId);
  if (hit && hit.expiresAt > Date.now()) return hit.token;
  try {
    const data = await metaGraphGet(`/${pageId}`, { fields: 'access_token' });
    const token = typeof data?.access_token === 'string' ? data.access_token : null;
    metaPageTokenCache.set(pageId, { token, expiresAt: Date.now() + 30 * 60 * 1000 });
    return token;
  } catch {
    metaPageTokenCache.set(pageId, { token: null, expiresAt: Date.now() + 5 * 60 * 1000 });
    return null;
  }
}

/** 광고주에 연결된 Meta 광고 계정 ID들 */
async function metaAccountIdsForAdvertiser(tenantId, advertiserId) {
  const r = await pgPool.query(
    `SELECT account_id, extra_account_ids FROM media_accounts WHERE tenant_id=$1 AND advertiser_id::text=$2 AND channel='meta' AND account_id IS NOT NULL AND account_id <> ''`,
    [tenantId, String(advertiserId)]
  );
  // 계정이 여러 개인 광고주(extra_account_ids)도 모든 계정의 잠재고객 양식을 봅니다.
  return [...new Set(r.rows.flatMap(x => accountIdsOfRow(x)).map(x => actId(x)).filter(Boolean))];
}

/**
 * 광고주에 연결된 Meta 광고계정 전부에 같은 조회를 차례로 합니다(동시에 부르면 Meta 호출 한도에 걸리기 쉬움).
 * 한 계정이라도 실패하면 어느 계정인지 붙여서 전체를 실패시킵니다. 일부 계정만 저장되면 날짜별 합계가
 * 틀린 채로 남기 때문입니다. 계정이 하나면 예전과 똑같은 오류 메시지를 그대로 던집니다.
 */
/** Meta 광고계정 ID → 계정 이름(캠페인 목록에서 계정을 구분하는 데만 씀). 10분 캐시, 실패하면 빈 맵. */
let metaAccountNameCache = { at: 0, map: new Map() };
async function metaAccountNameMap() {
  if (Date.now() - metaAccountNameCache.at < 10 * 60 * 1000) return metaAccountNameCache.map;
  try {
    const list = await metaListAdAccounts();
    const map = new Map();
    for (const a of list || []) {
      const bare = bareMetaAccountId(a.account_id || a.id);
      if (bare) map.set(bare, a.name || '');
    }
    metaAccountNameCache = { at: Date.now(), map };
  } catch (error) {
    console.error('[meta] 광고계정 이름 조회 실패(계정 끝자리로 표시):', error?.message || error);
    metaAccountNameCache = { at: Date.now() - 9 * 60 * 1000, map: metaAccountNameCache.map };
  }
  return metaAccountNameCache.map;
}

async function metaForEachAccount(accountIds, fn) {
  const ids = Array.isArray(accountIds) ? accountIds.filter(Boolean) : [];
  const results = [];
  for (const id of ids) {
    try {
      results.push(await fn(id));
    } catch (error) {
      if (ids.length < 2) throw error;
      throw Object.assign(new Error(accountFailureMessage(id, error)), { status: error?.status });
    }
  }
  return results;
}

/**
 * 광고주의 리드 양식 목록. 광고 계정이 홍보하는 페이지(없으면 최근 광고에 쓰인 페이지)의 양식만 모읍니다.
 * @returns {Promise<{ forms: ReturnType<typeof normalizeLeadForm>[], pages: { id: string, name: string }[], errors: string[], noAccount: boolean }>}
 */
async function metaLeadFormsForAdvertiser(tenantId, advertiserId, { fresh = false } = {}) {
  const cacheKey = `${tenantId}|${advertiserId}`;
  const hit = metaLeadFormsCache.get(cacheKey);
  if (!fresh && hit && Date.now() - hit.at < META_LEAD_FORMS_TTL_MS) return hit.value;
  const accounts = await metaAccountIdsForAdvertiser(tenantId, advertiserId);
  const errors = [];
  const pages = new Map();
  for (const acc of accounts) {
    try {
      const data = await metaGraphGet(`/${acc}/promote_pages`, { fields: 'id,name', limit: '100' });
      for (const p of Array.isArray(data?.data) ? data.data : []) if (p?.id) pages.set(String(p.id), { id: String(p.id), name: String(p.name || '') });
    } catch (e) { errors.push(`광고 계정 ${acc} 페이지 조회: ${e?.message || e}`); }
    if (!pages.size) {
      try {
        const ads = await metaGraphGet(`/${acc}/ads`, { fields: 'creative{object_story_spec{page_id},actor_id,effective_object_story_id}', limit: '100' });
        for (const id of pageIdsFromAds(ads?.data)) if (!pages.has(id)) pages.set(id, { id, name: '' });
      } catch (e) { errors.push(`광고 계정 ${acc} 광고 조회: ${e?.message || e}`); }
    }
  }
  const forms = [];
  for (const page of [...pages.values()].slice(0, 20)) {
    const token = await metaPageToken(page.id);
    try {
      if (!page.name) {
        const info = await metaGraphGetAs(token, `/${page.id}`, { fields: 'name' }).catch(() => null);
        if (info?.name) page.name = String(info.name);
      }
      let after = '';
      for (let i = 0; i < 5; i += 1) {
        const data = await metaGraphGetAs(token, `/${page.id}/leadgen_forms`, {
          fields: 'id,name,status,created_time,leads_count,questions{key,label,type}', limit: '100', ...(after ? { after } : {}),
        });
        for (const f of Array.isArray(data?.data) ? data.data : []) forms.push(normalizeLeadForm(f, page));
        after = data?.paging?.next ? String(data?.paging?.cursors?.after || '') : '';
        if (!after) break;
      }
    } catch (e) { errors.push(`페이지 ${page.name || page.id} 양식 조회: ${e?.message || e}`); }
  }
  forms.sort((a, b) => String(b.createdTime || '').localeCompare(String(a.createdTime || '')));
  const value = { forms, pages: [...pages.values()], errors, noAccount: accounts.length === 0 };
  // 오류 없이 읽은 결과만 잠시 기억합니다(권한을 고친 뒤 바로 다시 볼 수 있게).
  if (!errors.length) metaLeadFormsCache.set(cacheKey, { at: Date.now(), value });
  return value;
}

/** 양식 응답(리드). 접수 시각 기준 기간, 최대 MAX_LEADS_PER_REQUEST건. */
async function metaFetchLeads(form, range) {
  const token = await metaPageToken(form.pageId);
  const fullFields = 'id,created_time,ad_name,adset_name,campaign_name,form_id,field_data,custom_disclaimer_responses,is_organic,platform';
  const basicFields = 'id,created_time,form_id,field_data,is_organic';
  const leads = [];
  let fields = fullFields;
  let after = '';
  let truncated = false;
  for (let i = 0; i < 100; i += 1) {
    let data;
    try {
      data = await metaGraphGetAs(token, `/${form.id}/leads`, { fields, limit: '500', filtering: leadTimeFilter(range.fromTs, range.toTs), ...(after ? { after } : {}) });
    } catch (e) {
      // 광고 이름 같은 필드는 ads_management가 있어야 줍니다. 처음 요청에서 막히면 기본 필드로 다시 받습니다.
      if (fields === fullFields && !after) { fields = basicFields; i -= 1; continue; }
      throw e;
    }
    for (const l of Array.isArray(data?.data) ? data.data : []) leads.push(normalizeLead(l));
    if (leads.length >= MAX_LEADS_PER_REQUEST) { truncated = true; break; }
    after = data?.paging?.next ? String(data?.paging?.cursors?.after || '') : '';
    if (!after) break;
  }
  leads.sort((a, b) => String(b.createdTime).localeCompare(String(a.createdTime)));
  return { leads: leads.slice(0, MAX_LEADS_PER_REQUEST), truncated, adFieldsMissing: fields !== fullFields };
}

/**
 * 리드 메뉴 접근 확인. 통과하면 null, 막으면 { status, error }.
 * - 광고주 ID 필수, 요청자가 그 광고주를 볼 수 있어야 함(광고주 계정·광고주 1곳 팀원은 자기 광고주만).
 * - 광고주 계정(포털)은 유료 플랜(자동화 사용)이 있거나, 관리자가 계약·구독에서 '메타 잠재고객'을 직접 열어준 경우만.
 * - 회사 팀원(내부 계정)은 담당 광고주라면 역할과 관계없이 볼 수 있음(2026-12-16 결정: 팀원도 이 화면을 써야 함).
 *   광고 운영의 다른 화면과 같은 기준이며, 범위는 canAccessAdvertiser가 지킵니다.
 */
async function metaLeadsAccessDenied(requester, advertiserId) {
  if (!requester) return { status: 401, error: '인증이 필요합니다.' };
  if (requester.status && requester.status !== 'active') return { status: 403, error: '비활성 계정입니다.' };
  if (!advertiserId) return { status: 400, error: '광고주를 골라 주세요.' };
  if (!canAccessAdvertiser(requester, advertiserId)) return { status: 403, error: CAMPAIGN_ACCESS_DENIED };
  if (requester.isAdvertiserAccount) {
    const sub = await pgPool.query('SELECT entitlements, status FROM advertiser_subscriptions WHERE advertiser_id::text = $1', [String(advertiserId)]);
    if (!portalLeadsAllowed(sub.rows[0])) return { status: 402, error: PORTAL_LEADS_PLAN_REQUIRED, code: 'LEADS_PLAN_REQUIRED' };
    return null;
  }
  return null;
}

// ============================================================
// 메타 잠재고객 → 광고주 구글 시트 누적
// ------------------------------------------------------------
// 양식마다 광고주 시트(탭)를 정해 두면, 새 리드만 시트 맨 아래에 붙입니다(매시 10·40분, '지금 보내기').
// 시트에는 서비스 계정으로 씁니다. 광고주 시트를 그 계정 이메일에 편집자로 공유해야 합니다.
// 리드 내용은 로그에 남기지 않고, 처리 기록에는 건수만 남깁니다. 보낸 리드는 리드 ID만 저장합니다.
// ============================================================
let googleSheetsTokenCache = null;
function googleServiceAccount() { return serviceAccountFromEnv(process.env); }

const GOOGLE_SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
/** 서비스 계정 토큰(권한 범위마다 따로 보관) */
async function googleServiceToken(scope = GOOGLE_SHEETS_SCOPE) {
  const sa = googleServiceAccount();
  if (!sa) throw Object.assign(new Error('구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 서버에 설정되지 않았습니다.'), { status: 0 });
  if (!googleSheetsTokenCache || googleSheetsTokenCache.email !== sa.clientEmail) googleSheetsTokenCache = { email: sa.clientEmail, byScope: {} };
  const cached = googleSheetsTokenCache.byScope[scope];
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: serviceAccountJwt(sa, undefined, scope) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw Object.assign(new Error(`구글 인증 실패: ${data.error_description || data.error || res.status}`), { status: 0 });
  googleSheetsTokenCache.byScope[scope] = { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  return data.access_token;
}
function googleSheetsToken() { return googleServiceToken(GOOGLE_SHEETS_SCOPE); }

/**
 * 구글 시트 API 호출. 구글 쪽 일시 오류(429·5xx·연결 끊김)면 같은 요청을 몇 번 더 보냅니다.
 * 다시 보내도 결과가 같은 호출(읽기, 정해진 칸에 쓰기)만 다시 보내서 시트에 줄이 겹쳐 들어가지 않아요.
 */
async function sheetsApi(method, pathAndQuery, body) {
  const token = await googleSheetsToken();
  const repeatable = isRepeatableSheetCall(method, pathAndQuery);
  for (let attempt = 0; ; attempt += 1) {
    let res = null;
    let data = {};
    try {
      res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${pathAndQuery}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      data = await res.json().catch(() => ({}));
    } catch (e) {
      // 연결이 끊겼을 때: 다시 보내도 되는 호출이면 잠깐 뒤 다시, 아니면 그대로 오류로 알립니다.
      if (!repeatable || attempt >= SHEET_RETRY_DELAYS_MS.length) {
        throw Object.assign(new Error(sheetErrorMessage(0, e?.message || String(e), googleServiceAccount()?.clientEmail)), { status: 0 });
      }
    }
    if (res?.ok) return data;
    if (res && (!repeatable || !isRetryableSheetStatus(res.status) || attempt >= SHEET_RETRY_DELAYS_MS.length)) {
      const sa = googleServiceAccount();
      throw Object.assign(new Error(sheetErrorMessage(res.status, data?.error?.message, sa?.clientEmail)), { status: res.status });
    }
    console.warn(`[구글 시트] 일시 오류(${res?.status || '연결 실패'}) - ${SHEET_RETRY_DELAYS_MS[attempt] / 1000}초 뒤 다시 보냅니다(${attempt + 1}/${SHEET_RETRY_DELAYS_MS.length}).`);
    await new Promise(r => setTimeout(r, SHEET_RETRY_DELAYS_MS[attempt]));
  }
}

/** 시트 제목과 탭 목록 */
async function sheetInfo(spreadsheetId) {
  const data = await sheetsApi('GET', `${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`);
  return { title: String(data?.properties?.title || ''), tabs: (data?.sheets || []).map(x => String(x?.properties?.title || '')) };
}

/** 탭이 없으면 만들고, 첫 줄(제목 줄)을 돌려줍니다. */
async function prepareSheetTab(spreadsheetId, sheetName) {
  const info = await sheetInfo(spreadsheetId);
  if (!info.tabs.includes(sheetName)) {
    await sheetsApi('POST', `${encodeURIComponent(spreadsheetId)}:batchUpdate`, { requests: [{ addSheet: { properties: { title: sheetName } } }] });
  }
  const first = await sheetsApi('GET', `${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1Range(sheetName, 'A1:ZZ2'))}`);
  const values = Array.isArray(first?.values) ? first.values : [];
  return { title: info.title, firstRow: (values[0] || []).map(v => String(v ?? '')), hasRows: values.length > 1 };
}

async function writeSheetHeader(spreadsheetId, sheetName, header) {
  await sheetsApi('PUT', `${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1Range(sheetName, 'A1'))}?valueInputOption=RAW`, { values: [header] });
}

// ============================================================
// 광고주 데일리 보고 시트 (보고서 센터 > 시트 데일리 보고)
// ------------------------------------------------------------
// 광고주가 이미 쓰는 보고 시트(월별 탭)를 읽어, 유니버스 매체 데이터(자동값)와 마케터 수정값을 맞춘 뒤
// '시트에 반영'을 누를 때만 입력 칸에 씁니다. 수식 칸은 절대 쓰지 않습니다. 쓰기 전 미리보기를 먼저 보여줍니다.
// ============================================================
/** 보기: 직원(광고주 계정 아님) 중 보고서 보기 권한. 고치기·반영: 보고서 생성 권한. */
function canViewReportSheets(requester) {
  return Boolean(requester && !requester.isAdvertiserAccount && (hasPermission(requester, 'reports.view') || hasPermission(requester, 'reports.generate')));
}
function canEditReportSheets(requester) {
  return Boolean(requester && !requester.isAdvertiserAccount && hasPermission(requester, 'reports.generate'));
}

/** 탭 하나를 값·수식 두 번 읽습니다. 탭이 없으면 null. */
async function readReportSheetTab(spreadsheetId, tabName) {
  const info = await sheetInfo(spreadsheetId);
  if (!info.tabs.includes(tabName)) return { title: info.title, tabs: info.tabs, values: null, formulas: null };
  const range = encodeURIComponent(a1Range(tabName, SHEET_READ_RANGE));
  const base = `${encodeURIComponent(spreadsheetId)}/values/${range}`;
  const [v, f] = await Promise.all([
    sheetsApi('GET', `${base}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`),
    sheetsApi('GET', `${base}?valueRenderOption=FORMULA&dateTimeRenderOption=SERIAL_NUMBER`),
  ]);
  return { title: info.title, tabs: info.tabs, values: Array.isArray(v?.values) ? v.values : [], formulas: Array.isArray(f?.values) ? f.values : [] };
}

/** 이 광고주·월의 유니버스 자동값 */
async function reportSheetAutoValues(tenantId, advertiserId, month, extraRows = []) {
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const to = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  const r = await pgQueryWithRetry(
    `SELECT channel, to_char(date,'YYYY-MM-DD') AS date, spend, revenue, purchases, db_count AS "dbCount"
       FROM daily_metrics
      WHERE tenant_id=$1 AND advertiser_id=$2 AND channel = ANY($3::text[]) AND date BETWEEN $4::date AND $5::date`,
    [tenantId, advertiserId, REPORT_SHEET_CHANNELS, from, to]
  );
  return autoValuesFromMetrics([...r.rows, ...extraRows]);
}

// ---- 자사몰 매출: GA4 구매 매출(취소·환불 미반영) ----
/** GA4 Data API runReport. 속성에 서비스 계정을 뷰어로 추가해야 읽힙니다. */
async function ga4DailyRevenue(propertyId, from, to) {
  const token = await googleServiceToken(GA4_SCOPE);
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(ga4ReportBody(from, to)),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(ga4ErrorMessage(res.status, data?.error, googleServiceAccount()?.clientEmail)), { status: res.status });
  return parseGa4DailyRows(data);
}

const ga4LastFetch = new Map(); // `${advertiserId}:${month}` → ms

/** 이 광고주·월의 GA4 매출을 불러와 저장합니다. 30분 안에 불러왔으면 건너뜁니다(force면 바로). */
async function syncGa4Month(tenantId, linkRow, month, { force = false } = {}) {
  if (!linkRow) return { skipped: true };
  const range = ga4MonthRange(month, kstToday());
  if (!range) return { skipped: true };
  const key = `${linkRow.advertiser_id}:${month}`;
  if (!force && (ga4LastFetch.get(key) || 0) > Date.now() - GA4_REFRESH_MS) return { skipped: true };
  ga4LastFetch.set(key, Date.now());
  try {
    const rows = await ga4DailyRevenue(linkRow.property_id, range.from, range.to);
    for (const r of rows) {
      await pgPool.query(
        `INSERT INTO ga4_daily_revenue (tenant_id, advertiser_id, date, property_id, revenue, purchases, fetched_at)
         VALUES ($1,$2,$3,$4,$5,$6,now())
         ON CONFLICT (advertiser_id, date) DO UPDATE SET property_id=EXCLUDED.property_id, revenue=EXCLUDED.revenue,
           purchases=EXCLUDED.purchases, fetched_at=now()`,
        [tenantId, linkRow.advertiser_id, r.date, linkRow.property_id, r.revenue, r.purchases]
      );
    }
    await pgPool.query('UPDATE advertiser_ga4_links SET last_synced_at=now(), last_error=NULL, updated_at=now() WHERE id=$1', [linkRow.id]);
    return { ok: true, days: rows.length };
  } catch (error) {
    ga4LastFetch.delete(key);
    const message = String(error?.message || 'GA4에서 매출을 가져오지 못했어요.').slice(0, 500);
    await pgPool.query('UPDATE advertiser_ga4_links SET last_error=$2, updated_at=now() WHERE id=$1', [linkRow.id, message]).catch(() => {});
    return { error: message };
  }
}

/** 저장된 GA4 매출(다른 속성으로 바꾸기 전 값은 빼고) → autoValuesFromMetrics용 줄 */
async function ga4MetricRows(tenantId, linkRow, month) {
  if (!linkRow) return [];
  const r = await pgPool.query(
    `SELECT 'ga4' AS channel, to_char(date,'YYYY-MM-DD') AS date, revenue::float8 AS revenue, purchases::float8 AS purchases
       FROM ga4_daily_revenue WHERE tenant_id=$1 AND advertiser_id=$2 AND property_id=$3 AND to_char(date,'YYYY-MM')=$4`,
    [tenantId, linkRow.advertiser_id, linkRow.property_id, month]
  );
  return r.rows;
}

// ---- 소재 분석: GA4 utm_content(매체 소재 ID) 기준 소재별 자사몰 주문·매출 ----
async function ga4CreativeReport(propertyId, from, to) {
  const token = await googleServiceToken(GA4_SCOPE);
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(ga4CreativeReportBody(from, to)),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(ga4ErrorMessage(res.status, data?.error, googleServiceAccount()?.clientEmail)), { status: res.status });
  return parseGa4CreativeRows(data);
}

const ga4CreativeLastFetch = new Map(); // advertiserId → { at, from, to, propertyId }

/** 이 광고주의 기간(최대 92일) GA4 소재별 매출을 불러와 저장합니다. 30분 안에 같은 기간을 불러왔으면 건너뜁니다. */
async function syncGa4Creatives(tenantId, linkRow, from, to, { force = false } = {}) {
  if (!linkRow || !googleServiceAccount()) return { skipped: true };
  const range = storeAttributionRange(from, to, kstToday());
  if (!range) return { skipped: true };
  const last = ga4CreativeLastFetch.get(linkRow.advertiser_id);
  if (!force && last && last.propertyId === linkRow.property_id && last.at > Date.now() - GA4_REFRESH_MS && last.from <= range.from && last.to >= range.to) return { skipped: true };
  ga4CreativeLastFetch.set(linkRow.advertiser_id, { at: Date.now(), ...range, propertyId: linkRow.property_id });
  try {
    const rows = await ga4CreativeReport(linkRow.property_id, range.from, range.to);
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      // 기간 안 값을 통째로 바꿉니다(GA4가 나중에 고친 값·사라진 줄도 맞춰집니다).
      await client.query('DELETE FROM ga4_creative_daily WHERE tenant_id=$1 AND advertiser_id=$2 AND property_id=$3 AND date BETWEEN $4::date AND $5::date',
        [tenantId, linkRow.advertiser_id, linkRow.property_id, range.from, range.to]);
      for (const r of rows) {
        await client.query(
          `INSERT INTO ga4_creative_daily (tenant_id, advertiser_id, property_id, date, source, medium, campaign, content, sessions, purchases, revenue, fetched_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
           ON CONFLICT (advertiser_id, property_id, date, source, medium, campaign, content) DO UPDATE SET
             sessions=ga4_creative_daily.sessions+EXCLUDED.sessions, purchases=ga4_creative_daily.purchases+EXCLUDED.purchases,
             revenue=ga4_creative_daily.revenue+EXCLUDED.revenue, fetched_at=now()`,
          [tenantId, linkRow.advertiser_id, linkRow.property_id, r.date, r.source, r.medium, r.campaign, r.content, r.sessions, r.purchases, r.revenue]
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    await pgPool.query('UPDATE advertiser_ga4_links SET creative_synced_at=now(), creative_error=NULL, updated_at=now() WHERE id=$1', [linkRow.id]);
    return { ok: true, rows: rows.length };
  } catch (error) {
    ga4CreativeLastFetch.delete(linkRow.advertiser_id);
    const message = String(error?.message || 'GA4에서 소재별 매출을 가져오지 못했어요.').slice(0, 500);
    await pgPool.query('UPDATE advertiser_ga4_links SET creative_error=$2, updated_at=now() WHERE id=$1', [linkRow.id, message]).catch(() => {});
    return { error: message };
  }
}

function ga4CreativeLinkView(row, syncError) {
  if (!row || row.creative_revenue === false) return null;
  return { propertyId: row.property_id, lastSyncedAt: row.creative_synced_at || null, lastError: syncError || row.creative_error || null, note: STORE_ATTRIBUTION_NOTE, sharedWithReport: row.daily_revenue !== false };
}

function forgetGa4Caches(advertiserId) {
  for (const k of [...ga4LastFetch.keys()]) if (k.startsWith(`${advertiserId}:`)) ga4LastFetch.delete(k);
  ga4CreativeLastFetch.delete(advertiserId);
  clearStoreRevenueCache(advertiserId);
}

function ga4LinkView(row, syncError) {
  if (!row) return null;
  return { propertyId: row.property_id, lastSyncedAt: row.last_synced_at, lastError: syncError || row.last_error || null, note: GA4_NOTE };
}

async function reportSheetEdits(tenantId, advertiserId, month) {
  const r = await pgPool.query(
    `SELECT to_char(date,'YYYY-MM-DD') AS date, row_key AS "rowKey", value::float8 AS value, edited_by_name AS "editedBy", edited_at AS "editedAt"
       FROM report_daily_edits WHERE tenant_id=$1 AND advertiser_id=$2 AND to_char(date,'YYYY-MM')=$3`,
    [tenantId, advertiserId, month]
  );
  return r.rows;
}

function reportSheetLinkView(row) {
  if (!row) return null;
  return {
    spreadsheetId: row.spreadsheet_id, spreadsheetTitle: row.spreadsheet_title, tabPattern: row.tab_pattern,
    rowMap: row.row_map && typeof row.row_map === 'object' ? row.row_map : {},
    lastPushedAt: row.last_pushed_at, lastPushedBy: row.last_pushed_by || '', lastPushCount: row.last_push_count || 0, lastError: row.last_error || null,
  };
}

// ---- KPI 매출 기준: 자사몰 매출(시트 데일리 보고 입력값 → GA4 → 보고 시트 순) ----
const storeRevenueCache = new Map(); // `${advertiserId}:${month}` → { at, data }

/** 이 광고주의 from~to 자사몰 매출 { date: { value, source } }. 달마다 10분 동안 다시 읽지 않습니다. */
async function storeRevenueFor(tenantId, advertiserId, from, to) {
  const months = monthsBetween(from, to) || [];
  const parts = [];
  for (const month of months) {
    const key = `${advertiserId}:${month}`;
    const hit = storeRevenueCache.get(key);
    if (hit && hit.at > Date.now() - STORE_REVENUE_CACHE_MS) { parts.push(hit.data); continue; }
    try {
      const state = await buildReportSheetState(tenantId, advertiserId, month);
      // 자사몰 API(FLEXG 등)가 연동되면 여기서 날짜별 값을 두 번째 인자로 넘기면 됩니다.
      const data = storeRevenueFromGrid(state.grid);
      storeRevenueCache.set(key, { at: Date.now(), data });
      parts.push(data);
    } catch (error) {
      console.warn('[KPI 자사몰 매출] 읽기 실패', advertiserId, month, error?.message || error);
    }
  }
  return mergeStoreRevenue(parts, from, to);
}
function clearStoreRevenueCache(advertiserId) {
  for (const key of storeRevenueCache.keys()) if (key.startsWith(`${advertiserId}:`)) storeRevenueCache.delete(key);
}
/** KPI 매출 기준을 바꿀 수 있는 사람: 광고주 계정이 아닌 회사 직원 중 광고주 관리 권한이 있는 사람 */
function canEditKpiRevenueBasis(requester) {
  return Boolean(requester && !requester.isAdvertiserAccount && hasPermission(requester, 'advertisers.manage'));
}

/**
 * 화면용 표와(시트가 연결돼 있으면) 시트 구조를 함께 만듭니다.
 * @returns {Promise<{ link: any, tabName: string|null, sheetError: string|null, layout: any, grid: any, edits: any[] }>}
 */
async function buildReportSheetState(tenantId, advertiserId, month, { forceGa4 = false } = {}) {
  const linkRow = (await pgPool.query('SELECT * FROM report_sheet_links WHERE tenant_id=$1 AND advertiser_id=$2', [tenantId, advertiserId])).rows[0] || null;
  let ga4Row = (await pgPool.query('SELECT * FROM advertiser_ga4_links WHERE tenant_id=$1 AND advertiser_id=$2', [tenantId, advertiserId])).rows[0] || null;
  // 소재 분석에서만 쓰려고 연결한 GA4는 시트·KPI 자사몰 매출에 쓰지 않습니다.
  if (ga4Row && ga4Row.daily_revenue === false) ga4Row = null;
  let ga4Error = null;
  if (ga4Row && googleServiceAccount()) {
    const synced = await syncGa4Month(tenantId, ga4Row, month, { force: forceGa4 });
    if (synced.error) ga4Error = synced.error;
    if (synced.ok) ga4Row = (await pgPool.query('SELECT * FROM advertiser_ga4_links WHERE id=$1', [ga4Row.id])).rows[0] || ga4Row;
  }
  const ga4Rows = await ga4MetricRows(tenantId, ga4Row, month);
  const [auto, edits] = await Promise.all([reportSheetAutoValues(tenantId, advertiserId, month, ga4Rows), reportSheetEdits(tenantId, advertiserId, month)]);
  let layout = null;
  let sheetError = null;
  let tabName = null;
  if (linkRow) {
    tabName = tabNameFor(linkRow.tab_pattern, month);
    if (!googleServiceAccount()) sheetError = '서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 아직 설정되지 않아 시트를 읽지 못했어요.';
    else {
      try {
        const tab = await readReportSheetTab(linkRow.spreadsheet_id, tabName);
        if (!tab.values) sheetError = `시트에 '${tabName}' 탭이 없어요. 탭을 먼저 만들어 주세요(지난달 탭을 복사해 날짜만 바꾸면 돼요).`;
        else {
          layout = parseSheetLayout(tab.values, tab.formulas, month);
          if (!layout.found) { sheetError = `'${tabName}' 탭에서 ${layout.reason}`; layout = null; }
        }
      } catch (error) {
        sheetError = error?.message || '시트를 읽지 못했어요.';
      }
    }
  }
  const grid = buildReportGrid(layout, linkRow?.row_map || {}, auto, edits, month);
  return { linkRow, link: reportSheetLinkView(linkRow), ga4: ga4LinkView(ga4Row, ga4Error), tabName, sheetError, layout, grid, edits };
}

/** 탭 전체 값(제목 줄 포함). formatted=true면 시트에 보이는 모양, 아니면 날짜는 일련번호로. */
async function readSheetRows(spreadsheetId, sheetName, formatted = false) {
  const opt = formatted ? 'valueRenderOption=FORMATTED_VALUE' : 'valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER';
  const data = await sheetsApi('GET', `${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1Range(sheetName, 'A1:ZZ'))}?${opt}`);
  return Array.isArray(data?.values) ? data.values : [];
}

/** 이미 쓰는 시트에 넣기: 정해진 줄(startRow)부터 정확히 씁니다. 시트가 값을 해석해서(USER_ENTERED) 날짜·숫자 모양을 기존 줄과 맞추고, null 칸은 건드리지 않습니다. 시트 줄 수가 모자라면 빈 줄만 덧붙입니다. */
async function writeMatchedRows(spreadsheetId, sheetName, startRow, rows, inputOption = 'USER_ENTERED') {
  if (!rows.length) return;
  const width = Math.max(1, ...rows.map(r => r.length));
  const endRow = startRow + rows.length - 1;
  const meta = await sheetsApi('GET', `${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title,gridProperties.rowCount,gridProperties.columnCount)`);
  const tab = (meta?.sheets || []).map(x => x?.properties || {}).find(p => String(p.title || '') === sheetName);
  if (!tab) throw new Error('시트 탭을 찾지 못했어요.');
  const requests = [];
  const rowCount = Number(tab.gridProperties?.rowCount || 0);
  const colCount = Number(tab.gridProperties?.columnCount || 0);
  if (rowCount && endRow > rowCount) requests.push({ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: endRow - rowCount } });
  if (colCount && width > colCount) requests.push({ appendDimension: { sheetId: tab.sheetId, dimension: 'COLUMNS', length: width - colCount } });
  if (requests.length) await sheetsApi('POST', `${encodeURIComponent(spreadsheetId)}:batchUpdate`, { requests });
  const range = a1Range(sheetName, `A${startRow}:${colLetterOf(width)}${endRow}`);
  await sheetsApi('PUT', `${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=${inputOption}`, { range, majorDimension: 'ROWS', values: rows });
}

function colLetterOf(n) {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** 설정을 고칠 수 있는 사람: 전체 광고주를 보는 팀원·관리자 중 광고주 관리 권한이 있는 사람(광고주 계정·광고주 1곳 팀원은 보기만). */
function canManageLeadSheets(requester) {
  return Boolean(requester && !requester.isAdvertiserAccount && aiActionAdvertiserScope(requester) === null && hasPermission(requester, 'advertisers.manage'));
}

function leadSheetSyncView(row) {
  return {
    id: String(row.id), formId: row.form_id, formName: row.form_name, spreadsheetId: row.spreadsheet_id, spreadsheetTitle: row.spreadsheet_title,
    sheetName: row.sheet_name, columns: Array.isArray(row.columns) ? row.columns : [],
    startDate: row.start_date instanceof Date ? row.start_date.toISOString().slice(0, 10) : String(row.start_date || '').slice(0, 10),
    enabled: row.enabled, lastRunAt: row.last_run_at, lastTriedAt: row.updated_at,
    mode: row.mode === 'match' ? 'match' : 'columns', matchHeader: Array.isArray(row.match_header) ? row.match_header : [],
    matchMapping: Array.isArray(row.match_mapping) ? row.match_mapping : [], matchFormats: normalizeMatchFormats(row.match_formats), lastSent: row.last_sent, totalSent: row.total_sent, lastError: row.last_error || null,
  };
}

const leadSheetSyncRunning = new Set();
/**
 * 시트 하나에 새 리드를 붙입니다. 이 광고주의 양식인지, 이 시트를 다른 광고주가 쓰지 않는지 매번 다시 확인합니다.
 * @returns {Promise<{ sent: number, error: string | null }>}
 */
async function runMetaLeadSheetSync(row, trigger, actor = '') {
  const id = String(row.id);
  if (leadSheetSyncRunning.has(id)) return { sent: 0, error: '이미 보내는 중이에요.' };
  leadSheetSyncRunning.add(id);
  let sent = 0;
  let error = null;
  try {
    const other = await pgPool.query('SELECT 1 FROM meta_lead_sheet_syncs WHERE spreadsheet_id=$1 AND advertiser_id<>$2 LIMIT 1', [row.spreadsheet_id, row.advertiser_id]);
    if (other.rows.length) throw new Error('이 시트를 다른 광고주도 쓰고 있어 보내지 않았어요. 광고주마다 다른 시트를 써 주세요.');
    const list = await metaLeadFormsForAdvertiser(row.tenant_id, row.advertiser_id);
    const form = list.forms.find(f => f.id === row.form_id);
    if (!form) throw new Error('이 광고주의 리드 양식을 찾지 못했어요(양식이 지워졌거나 권한이 바뀌었을 수 있어요).');
    const columns = normalizeSheetColumns(row.columns, form.questions);
    if (row.mode !== 'match' && !columns.length) throw new Error('보낼 항목이 없어요.');
    const win = syncWindow(row.start_date instanceof Date ? row.start_date.toISOString().slice(0, 10) : String(row.start_date).slice(0, 10), row.last_run_at);
    const range = normalizeLeadRange(win.from, win.to);
    if ('error' in range) throw new Error(range.error);
    const { leads } = await metaFetchLeads(form, range);
    const ids = leads.map(l => l.id).filter(Boolean);
    const sentRes = ids.length ? await pgPool.query('SELECT lead_id FROM meta_lead_sheet_sent WHERE sync_id=$1 AND lead_id = ANY($2::text[])', [id, ids]) : { rows: [] };
    const fresh = newLeadsInOrder(leads, new Set(sentRes.rows.map(r => r.lead_id)));
    if (row.mode === 'match') {
      // 이미 쓰는 시트: 제목 줄이 저장할 때와 같은지 확인하고, 짝지은 열에만 시트 모양대로 넣습니다.
      const savedHeader = Array.isArray(row.match_header) ? row.match_header.map(String) : [];
      const mapping = normalizeSheetMapping(row.match_mapping, savedHeader, form.questions);
      if (!mapping.some(Boolean)) throw new Error('시트 열과 짝지은 항목이 없어요.');
      const all = await readSheetRows(row.spreadsheet_id, row.sheet_name);
      const header = trimHeader(all[0]);
      if (mapping.some((key, i) => key && header[i] !== savedHeader[i])) throw new Error('시트 제목 줄이 설정할 때와 달라졌어요. 시트 설정에서 열을 다시 맞춰 주세요.');
      const createdIdx = mapping.indexOf('created');
      const existing = new Set(createdIdx >= 0 ? all.slice(1).map(r => cellCreatedKey(r?.[createdIdx])).filter(Boolean) : []);
      // 시트에 같은 접수 시각 줄이 이미 있으면(직접 넣었거나 다른 도구가 넣은 리드) 건너뜁니다.
      const already = createdIdx >= 0 ? fresh.filter(l => existing.has(formatCreatedAs(l.createdTime, 'hh'))) : [];
      if (already.length) await pgPool.query('INSERT INTO meta_lead_sheet_sent (sync_id, lead_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [id, already.map(l => l.id)]);
      const toWrite = fresh.filter(l => !already.includes(l));
      let next = nextEmptyRow(all);
      const formats = normalizeMatchFormats(row.match_formats);
      for (let i = 0; i < toWrite.length; i += 500) {
        const part = toWrite.slice(i, i + 500);
        await writeMatchedRows(row.spreadsheet_id, row.sheet_name, next, part.map(l => matchedSheetRow(l, mapping, formats, form.questions)));
        await pgPool.query('INSERT INTO meta_lead_sheet_sent (sync_id, lead_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [id, part.map(l => l.id)]);
        next += part.length;
        sent += part.length;
      }
    } else {
      const tab = await prepareSheetTab(row.spreadsheet_id, row.sheet_name);
      if (!tab.firstRow.some(v => v.trim())) await writeSheetHeader(row.spreadsheet_id, row.sheet_name, sheetHeader(columns, form.questions));
      if (tab.title && tab.title !== row.spreadsheet_title) await pgPool.query('UPDATE meta_lead_sheet_syncs SET spreadsheet_title=$2 WHERE id=$1', [id, tab.title]);
      // 시트 중간에 빈 줄이 있어도 마지막으로 채워진 줄 다음에 씁니다(append는 첫 빈 줄에서 표가 끝난다고 보고 위쪽에 끼워 넣어요).
      let next = fresh.length ? nextEmptyRow(await readSheetRows(row.spreadsheet_id, row.sheet_name, true)) : 2;
      for (let i = 0; i < fresh.length; i += 500) {
        const part = fresh.slice(i, i + 500);
        // 모든 칸을 글자 그대로(RAW) 써서 수식이 만들어지지 않습니다.
        await writeMatchedRows(row.spreadsheet_id, row.sheet_name, next, part.map(l => leadSheetRow(l, columns, form.questions)), 'RAW');
        await pgPool.query('INSERT INTO meta_lead_sheet_sent (sync_id, lead_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [id, part.map(l => l.id)]);
        next += part.length;
        sent += part.length;
      }
    }
  } catch (e) {
    error = String(e?.message || e).slice(0, 300);
  } finally {
    leadSheetSyncRunning.delete(id);
  }
  await pgPool.query(
    `UPDATE meta_lead_sheet_syncs SET last_run_at = CASE WHEN $3::text IS NULL THEN now() ELSE last_run_at END,
       last_sent=$2, total_sent = total_sent + $2, last_error=$3, updated_at=now() WHERE id=$1`,
    [id, sent, error]
  ).catch(err => console.error('[메타 잠재고객 시트] 상태 저장 실패:', err?.message || err));
  if (sent > 0 || trigger !== 'scheduled' || error) {
    const adv = await pgPool.query('SELECT name FROM advertisers WHERE id=$1', [row.advertiser_id]).catch(() => ({ rows: [] }));
    await addLog({
      action: META_LEADS_SHEET_SYNC_ACTION, advertiserId: String(row.advertiser_id), advertiserName: adv.rows[0]?.name || '', channel: 'meta',
      formId: row.form_id, formName: row.form_name, count: sent, trigger, ok: !error, actor,
    });
  }
  if (error) console.error(`[메타 잠재고객 시트] 보내기 실패 sync=${id}:`, error);
  else if (sent) console.log(`[메타 잠재고객 시트] sync=${id} ${sent}건 추가`);
  return { sent, error };
}

let metaLeadSheetSyncAllRunning = false;
async function runAllMetaLeadSheetSyncs() {
  if (metaLeadSheetSyncAllRunning || !metaConfigured() || !googleServiceAccount()) return;
  metaLeadSheetSyncAllRunning = true;
  try {
    const r = await pgPool.query('SELECT * FROM meta_lead_sheet_syncs WHERE enabled ORDER BY id');
    for (const row of r.rows) await runMetaLeadSheetSync(row, 'scheduled');
  } catch (error) {
    console.error('[메타 잠재고객 시트] 자동 보내기 오류:', error?.message || error);
  } finally {
    metaLeadSheetSyncAllRunning = false;
  }
}

let lastLeadSheetSyncKey = '';
function scheduleMetaLeadSheetSync() {
  setInterval(() => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: 'numeric', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (type) => parts.find(p => p.type === type)?.value;
    const minute = Number(get('minute'));
    const key = `${get('year')}-${get('month')}-${get('day')}-${get('hour')}-${minute}`;
    if (!SHEET_SYNC_MINUTES.includes(minute) || lastLeadSheetSyncKey === key) return;
    lastLeadSheetSyncKey = key;
    runAllMetaLeadSheetSyncs().catch(error => console.error('[메타 잠재고객 시트] 처리되지 않은 오류:', error?.message || error));
  }, 60_000);
  console.log(`[메타 잠재고객 시트] 자동 보내기 시작 - 매시 ${SHEET_SYNC_MINUTES.join('·')}분에 새 리드를 시트에 붙입니다.`);
}

/** "운영 중만 보기"에서 쓰는 Meta effective_status 필터. 캠페인·광고세트 둘 다 받는 값만 넣습니다(없는 값을 넣으면 Meta가 요청을 거부함). */
const META_ACTIVE_STATUSES = ['ACTIVE', 'IN_PROCESS', 'WITH_ISSUES'];
function metaCampaignStatus(effectiveStatus) {
  if (effectiveStatus === 'ACTIVE') return 'on';
  if (effectiveStatus === 'PAUSED') return 'off';
  if (effectiveStatus === 'IN_PROCESS' || effectiveStatus === 'PENDING_REVIEW') return 'review';
  if (effectiveStatus === 'CAMPAIGN_PAUSED' || effectiveStatus === 'ADSET_PAUSED') return 'off';
  return 'scheduled';
}

// Meta는 구매/리드 하나를 omni_purchase, purchase, offsite_conversion.fb_pixel_purchase 등
// 여러 action_type으로 "중복"해서 돌려줍니다. 전부 더하면 실제보다 부풀려집니다(광고 관리자
// 화면 값과 안 맞음). 반드시 우선순위상 "하나만" 골라 씁니다 — 절대 합산하지 않습니다.
const PURCHASE_ACTION_PRIORITY = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase'];
const LEAD_ACTION_PRIORITY = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'];
// 장바구니 담기/회원가입/결제시작은 서로 다른 이커머스 퍼널 단계라 하나로 합치지 않고 각각 따로 집계합니다.
// 리드/구매와 마찬가지로 같은 이벤트를 여러 action_type으로 중복 보고하므로, 종류별로 "우선순위상 하나만" 고릅니다.
const ADD_TO_CART_ACTION_PRIORITY = ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'];
const COMPLETE_REGISTRATION_ACTION_PRIORITY = ['omni_complete_registration', 'complete_registration', 'offsite_conversion.fb_pixel_complete_registration'];
const INITIATE_CHECKOUT_ACTION_PRIORITY = ['omni_initiated_checkout', 'initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'];
function pickAction(list, priorityTypes) {
  for (const type of priorityTypes) {
    const match = (list || []).find(a => a.action_type === type);
    if (match) return Number(match.value || 0);
  }
  return 0;
}
/** 장바구니 담기/회원가입/결제시작 3개를 한 번에 계산해서 객체로 돌려줍니다. */
function pickFunnelActions(list) {
  return {
    addToCart: pickAction(list, ADD_TO_CART_ACTION_PRIORITY),
    completeRegistration: pickAction(list, COMPLETE_REGISTRATION_ACTION_PRIORITY),
    initiateCheckout: pickAction(list, INITIATE_CHECKOUT_ACTION_PRIORITY),
  };
}

async function metaFetchInsights(accountId, since, until) {
  const id = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
  // 기간이 길면(예: 90일) Meta가 결과를 여러 페이지로 나눠서 줍니다.
  // limit을 넉넉히 주고, 그래도 다음 페이지(paging.next)가 있으면 끝까지 따라가서 다 가져옵니다.
  let rows = [];
  let after;
  for (let page = 0; page < 20; page++) { // 최대 20페이지(=대략 2000일치)까지 안전장치
    const data = await metaGraphGet(`/${id}/insights`, {
      time_range: JSON.stringify({ since, until }),
      fields: 'impressions,clicks,spend,actions,action_values,date_start,date_stop',
      time_increment: '1', // 날짜별로 쪼개서 반환
      level: 'account',
      limit: '100',
      ...(after ? { after } : {}),
    });
    rows = rows.concat(Array.isArray(data.data) ? data.data : []);
    after = data.paging?.cursors?.after;
    if (!after || !data.paging?.next) break;
  }
  return rows.map(row => ({
    date: row.date_start,
    impressions: Number(row.impressions || 0),
    clicks: Number(row.clicks || 0),
    spend: Number(row.spend || 0),
    dbCount: pickAction(row.actions, LEAD_ACTION_PRIORITY),
    // 구매 건수는 actions(횟수), 구매 전환값(매출)은 action_values(금액)에서 가져옵니다.
    purchases: pickAction(row.actions, PURCHASE_ACTION_PRIORITY),
    revenue: pickAction(row.action_values, PURCHASE_ACTION_PRIORITY),
    ...pickFunnelActions(row.actions),
  }));
}

/** Meta 레벨별 일별 인사이트. campaign/ad 모두 time_increment=1을 강제합니다. */
async function metaFetchLevelInsights(accountId, since, until, level) {
  const id = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
  const identityFields = level === 'campaign'
    ? 'campaign_id,campaign_name'
    : 'campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name';
  const allRows = [];
  // 캠페인/소재가 많은 계정은 90일치를 한 번에 요청하면 응답이 너무 커져서 Meta가
  // "Service temporarily unavailable"로 거부하는 경우가 있어, 30일 단위로 나눠서 요청합니다.
  for (const range of splitIntoChunks(since, until, 30)) {
    let rows = [];
    let after;
    for (let page = 0; page < 40; page++) {
      const data = await metaGraphGet(`/${id}/insights`, {
        time_range: JSON.stringify({ since: range.since, until: range.until }),
        fields: `${identityFields},impressions,clicks,spend,actions,action_values,date_start,date_stop`,
        time_increment: '1',
        level,
        limit: '500',
        ...(after ? { after } : {}),
      });
      rows = rows.concat(Array.isArray(data.data) ? data.data : []);
      after = data.paging?.cursors?.after;
      if (!after || !data.paging?.next) break;
    }
    allRows.push(...rows);
  }
  return allRows.map(row => ({
    date: row.date_start,
    campaignId: row.campaign_id || '',
    campaignName: row.campaign_name || '(이름 없음)',
    ...(level === 'ad' ? { adgroupId: row.adset_id || '', adgroupName: row.adset_name || '', adId: row.ad_id || '', adName: row.ad_name || '(이름 없음)' } : {}),
    impressions: Number(row.impressions || 0),
    clicks: Number(row.clicks || 0),
    spend: Number(row.spend || 0),
    dbCount: pickAction(row.actions, LEAD_ACTION_PRIORITY),
    purchases: pickAction(row.actions, PURCHASE_ACTION_PRIORITY),
    revenue: pickAction(row.action_values, PURCHASE_ACTION_PRIORITY),
    ...pickFunnelActions(row.actions),
  }));
}

async function metaFetchCampaignInsights(accountId, since, until) {
  return metaFetchLevelInsights(accountId, since, until, 'campaign');
}

async function metaFetchAdInsights(accountId, since, until) {
  return metaFetchLevelInsights(accountId, since, until, 'ad');
}

/**
 * Meta의 캠페인·광고세트·소재 "지금 현재" 상태를 가져옵니다. Insights 엔드포인트는
 * 성과만 주고 상태를 안 주기 때문에 별도 호출이 필요합니다. effective_status를 기준으로
 * 판정합니다 - status(사용자가 설정한 값)만 보면 예산 소진·심사 대기 등으로 실제로는
 * 꺼져 있는데 켜진 것처럼 보일 수 있습니다.
 */
function metaEffectiveStatusToOnOff(effectiveStatus) {
  if (!effectiveStatus) return 'unknown';
  if (['ACTIVE'].includes(effectiveStatus)) return 'on';
  if (['PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'ARCHIVED', 'DELETED', 'DISAPPROVED'].includes(effectiveStatus)) return 'off';
  return 'unknown'; // PENDING_REVIEW, WITH_ISSUES 등은 켜짐도 꺼짐도 아닌 중간 상태입니다.
}
async function metaFetchEntityStatuses(accountId, level) {
  const id = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
  const path = level === 'campaign' ? '/campaigns' : level === 'adset' ? '/adsets' : '/ads';
  const rows = []; let after;
  do {
    const data = await metaGraphGet(`/${id}${path}`, { fields: 'id,name,effective_status', limit: 200, ...(after ? { after } : {}) });
    for (const row of data?.data || []) rows.push({ id: row.id, name: row.name, status: metaEffectiveStatusToOnOff(row.effective_status) });
    after = data?.paging?.cursors?.after && data?.paging?.next ? data.paging.cursors.after : undefined;
  } while (after);
  return rows;
}

/** 광고 ID 목록으로 실제 소재 썸네일(이미지/영상) URL을 가져옵니다. */
// Meta의 call_to_action_type은 영어 enum이라, 화면에는 한국어로 번역해서 보여줍니다.
const CTA_LABEL_KO = {
  LEARN_MORE: '더 알아보기', SHOP_NOW: '지금 구매하기', SIGN_UP: '가입하기', BOOK_TRAVEL: '예약하기',
  CONTACT_US: '문의하기', DOWNLOAD: '다운로드', GET_QUOTE: '견적 받기', SUBSCRIBE: '구독하기',
  WATCH_MORE: '더 보기', APPLY_NOW: '지금 신청하기', CALL_NOW: '전화하기', GET_DIRECTIONS: '길찾기',
  MESSAGE_PAGE: '메시지 보내기', SEND_MESSAGE: '메시지 보내기', GET_OFFER: '혜택 받기', ORDER_NOW: '지금 주문하기',
  BOOK_NOW: '지금 예약하기', LISTEN_NOW: '듣기', PLAY_GAME: '게임 플레이', INSTALL_MOBILE_APP: '앱 설치',
  USE_APP: '앱 사용하기', OPEN_LINK: '링크 열기', GET_STARTED: '시작하기', REQUEST_TIME: '상담 예약',
  SEE_MENU: '메뉴 보기', DONATE_NOW: '기부하기', RECORD_NOW: '녹화하기', VISIT_PROFILE: '프로필 방문',
  FOLLOW_PAGE: '팔로우하기', SAVE: '저장하기', WHATSAPP_MESSAGE: '왓츠앱 메시지', NO_BUTTON: '버튼 없음',
};
function ctaLabelKo(raw) {
  if (!raw) return '';
  return CTA_LABEL_KO[raw] || raw;
}

/**
 * 광고의 실제 원본 영상 파일(source)은 더 높은 권한이 필요해 (#10) 에러로 막히는 계정이 많습니다.
 * 대신 Meta의 "광고 미리보기" 기능(광고관리자에서 보이는 것과 동일한 재생 가능한 미리보기)을 쓰면
 * 지금 갖고 있는 권한(ads_read) 그대로 동작합니다. iframe 태그 하나만 돌려줍니다.
 */
async function metaFetchAdPreview(adId, adFormat = 'MOBILE_FEED_STANDARD') {
  // 비율 제한이 덜한 포맷을 먼저 시도합니다.
  // DESKTOP/MOBILE_FEED_STANDARD는 1.91:1 ~ 4:5 범위를 모두 허용합니다.
  // INSTAGRAM_STANDARD는 1:1 또는 3:4만 허용해 기존 게시물 광고에서 오류가 납니다.
  const formats = adFormat === 'MOBILE_FEED_STANDARD'
    ? ['DESKTOP_FEED_STANDARD', 'MOBILE_FEED_STANDARD', 'INSTAGRAM_STANDARD', 'INSTAGRAM_STORY']
    : [adFormat, 'DESKTOP_FEED_STANDARD', 'MOBILE_FEED_STANDARD'];
  for (const fmt of formats) {
    try {
      const data = await metaGraphGet(`/${adId}/previews`, { ad_format: fmt });
      const body = data?.data?.[0]?.body || '';
      const srcMatch = body.match(/src="([^"]+)"/);
      if (srcMatch) return srcMatch[1].replace(/&amp;/g, '&');
    } catch { /* 다음 포맷 시도 */ }
  }
  return null;
}

// 레퍼런스 수집(콘텐츠 → 레퍼런스 수집 메뉴)에서 쓰는 플랫폼별 Connector 레지스트리입니다.
// 이 시점엔 metaGraphGet/metaConfigured/ctaLabelKo가 이미 함수 호이스팅으로 사용 가능합니다.
const REFERENCE_CONNECTORS = buildReferenceConnectors({ metaGraphGet, metaConfigured, ctaLabelKo });

async function metaFetchAdCreativeThumbnails(adIds, accountId) {
  const result = {};
  const chunkSize = 5; // Meta API "too much data" 방지 — 5개씩 나눠 조회합니다.
  const videoIds = [];
  const allImageHashes = new Set();
  const existingPostAdIds = []; // { adId, postId } - "기존 게시물 활용" 방식 광고들
  for (let i = 0; i < adIds.length; i += chunkSize) {
    const chunk = adIds.slice(i, i + chunkSize).filter(Boolean);
    if (!chunk.length) continue;
    try {
      // ① 핵심 식별 필드만 먼저 조회 (필드가 너무 많으면 Meta가 "too much data" 오류 반환)
      const data = await metaGraphGet('/', { ids: chunk.join(','), fields: 'creative{image_url,image_hash,thumbnail_url.width(1080),effective_object_story_id,object_story_id,effective_instagram_media_id,object_type,video_id}' });
      // ② 텍스트·CTA는 별도 배치로 분리 (object_story_spec 제거해 필드 크기 최소화)
      let detailData = {};
      try {
        detailData = await metaGraphGet('/', { ids: chunk.join(','), fields: 'creative{title,body,call_to_action_type}' });
      } catch (detailErr) {
        console.warn('[meta-creative] 상세 필드 조회 실패 (핵심 필드만 사용):', detailErr?.message);
      }
      for (const id of chunk) {
        const creative = data?.[id]?.creative;
        // 상세 필드를 핵심 creative에 병합합니다
        const detailCreative = detailData?.[id]?.creative || {};
        const mergedCreative = { ...creative, ...detailCreative, object_story_spec: detailCreative.object_story_spec || null };
        if (!creative) {
          // creative 필드가 없는 경우: Instagram 기존 게시물 광고이거나 토큰 권한 문제일 수 있습니다.
          // ad 레벨에서 직접 thumbnail_url을 조회해 폴백합니다.
          const errInfo = data?.[id];
          if (errInfo?.error) {
            console.error('[meta-creative] API 오류', id, errInfo.error?.message || JSON.stringify(errInfo.error).slice(0,100));
          } else {
            console.warn('[meta-creative] 소재 정보 없음 - 개별 조회 시도', id);
            // 개별 ad에서 thumbnail_url 직접 시도 (기존 게시물 광고 폴백)
            try {
              const single = await metaGraphGet(`/${id}`, {
                fields: 'creative{thumbnail_url.width(1080).height(1080),image_url,effective_instagram_media_id,effective_object_story_id}',
              });
              const sc = single?.creative;
              if (sc) {
                result[id] = {
                  mediaType: 'image',
                  thumbnailUrlFallback: sc.image_url || sc.thumbnail_url || null,
                  carouselFallback: null,
                  videoUrl: null,
                  title: null, body: null, cta: null,
                  igMediaId: sc.effective_instagram_media_id || null,
                  postId: sc.effective_object_story_id || null,
                };
                if (sc.effective_instagram_media_id) existingPostAdIds.push({ adId: id, postId: null, igMediaId: sc.effective_instagram_media_id });
                else if (sc.effective_object_story_id) existingPostAdIds.push({ adId: id, postId: sc.effective_object_story_id, igMediaId: null });
                console.log('[meta-creative] 개별 조회 성공', id);
                continue;
              }
            } catch (singleErr) {
              console.warn('[meta-creative] 개별 조회도 실패', id, singleErr?.message);
            }
          }
          continue;
        }
        const linkData = mergedCreative.object_story_spec?.link_data || mergedCreative.object_story_spec?.video_data || {};
        // 캐러셀(슬라이드) 광고는 child_attachments에 카드가 여러 장 들어있습니다. 각 카드의
        // 해시를 모아서, 아래에서 한 번에 원본 이미지로 바꿉니다(기존엔 첫 장만 쓰고 나머지는 버렸습니다).
        const carouselCards = Array.isArray(linkData.child_attachments) ? linkData.child_attachments : [];
        const isCarousel = carouselCards.length > 0;
        const mainImageHash = creative.image_hash || linkData.image_hash || null;
        if (mainImageHash) allImageHashes.add(mainImageHash);
        for (const c of carouselCards) if (c.image_hash) allImageHashes.add(c.image_hash);
        // "새 소재"가 아니라 "기존 게시물(인스타그램/페이스북 포스트)을 그대로 광고로 돌리는" 방식이면
        // object_story_spec 안에 이미지/영상 정보가 아예 없고, 게시물 ID로 그 게시물을 가리키기만
        // 합니다. 이 경우 게시물 자체를 별도로 조회해야 미리보기를 가져올 수 있습니다.
        // 페이스북 게시물은 effective_object_story_id(또는 object_story_id), 인스타그램 게시물은
        // effective_instagram_media_id를 쓰는 경우가 있어 둘 다 확인합니다.
        const postId = creative.effective_object_story_id || creative.object_story_id || null;
        const igMediaId = creative.effective_instagram_media_id || null;
        const hasOwnMedia = !!(mainImageHash || isCarousel || creative.image_url || linkData.picture);
        if (!hasOwnMedia && (postId || igMediaId)) {
          console.log(`[meta-existing-post] 소재 ${id}: 자체 이미지 없음, postId=${postId || '-'} igMediaId=${igMediaId || '-'}`);
          existingPostAdIds.push({ adId: id, postId, igMediaId });
        } else if (!hasOwnMedia) {
          console.log(`[meta-existing-post] 소재 ${id}: 자체 이미지도 없고 게시물 ID도 없음 (object_type=${creative.object_type || '-'})`);
        }
        result[id] = {
          mainImageHash,
          carouselHashes: isCarousel ? carouselCards.map(c => c.image_hash || null) : null,
          // 해시로 원본을 못 찾을 때를 대비한 대체값들 (아래 해시 조회 후에도 비어있으면 이걸 씁니다).
          // 캐러셀(슬라이드)의 link_data.picture는 "이 캐러셀을 지원하지 않는 구형 지면"에 보여줄
          // 대표 이미지일 뿐 실제 카드 내용과 무관해서 쓰지 않지만, creative.thumbnail_url은
          // 소재(ad) 하나하나마다 따로 생성되는 값이라 안전하게 최종 대비책으로 둡니다
          // (이게 없으면 카드 이미지 조회가 전부 실패했을 때 완전히 까맣게 뜹니다).
          thumbnailUrlFallback: isCarousel ? (creative.thumbnail_url || null) : (creative.image_url || linkData.picture || creative.thumbnail_url || null),
          carouselFallback: isCarousel ? carouselCards.map(c => c.picture || null) : null,
          mediaType: creative.video_id ? 'video' : (isCarousel ? 'carousel' : 'image'),
          videoId: creative.video_id || null,
          videoUrl: null, // 아래에서 비디오 소스를 한 번 더 조회해 채웁니다.
          title: creative.title || linkData.name || '',
          body: creative.body || linkData.message || '', // 설명란(인스타그램 캡션에 해당하는 본문 텍스트)
          description: linkData.description || '', // 링크 하단 보조 설명
          cta: ctaLabelKo(creative.call_to_action_type || linkData.call_to_action?.type || ''),
        };
        if (creative.video_id) videoIds.push(creative.video_id);
      }
    } catch (err) { console.error('[meta-creative 조회 실패]', chunk.length, '개 ID,', err?.message || err); }
  }

  // "기존 게시물 활용" 광고는 게시물/미디어 자체를 별도로 조회해서 미리보기를 채웁니다.
  if (existingPostAdIds.length) {
    console.log(`[meta-existing-post] 기존 게시물 활용 광고 ${existingPostAdIds.length}개 발견, 조회 시작`);
    const postIds = [...new Set(existingPostAdIds.map(x => x.postId).filter(Boolean))];
    const igMediaIds = [...new Set(existingPostAdIds.map(x => x.igMediaId).filter(Boolean))];
    const postInfo = {};
    const igMediaInfo = {};
    for (let i = 0; i < postIds.length; i += chunkSize) {
      const chunk = postIds.slice(i, i + chunkSize);
      try {
        // full_picture: 게시물의 대표 이미지(고화질). attachments: 캐러셀이면 subattachments에 카드별
        // 이미지가, 영상이면 target.id에 실제 영상 오브젝트 ID가 들어있어 재생 정보를 더 가져올 수 있습니다.
        const data = await metaGraphGet('/', {
          ids: chunk.join(','),
          fields: 'full_picture,message,attachments{media_type,media,url,target,subattachments{media,target}}',
        });
        for (const postId of chunk) {
          if (data?.[postId]) postInfo[postId] = data[postId];
          else console.error('[meta-existing-post] 페이스북 게시물 정보 없음(삭제되었거나 접근 권한 없음)', postId);
        }
      } catch (err) { console.error('[meta-existing-post 조회 실패]', chunk.length, '개, ', err?.message || err); }
    }
    for (let i = 0; i < igMediaIds.length; i += chunkSize) {
      const chunk = igMediaIds.slice(i, i + chunkSize);
      try {
        // 인스타그램 미디어 오브젝트는 페이스북 게시물과 필드 체계가 달라 따로 조회합니다.
        const data = await metaGraphGet('/', {
          ids: chunk.join(','),
          fields: 'media_url,thumbnail_url,permalink,caption,media_type,children{media_url,media_type}',
        });
        for (const mid of chunk) {
          if (data?.[mid]) igMediaInfo[mid] = data[mid];
          else console.error('[meta-existing-post] 인스타그램 미디어 정보 없음(삭제되었거나 접근 권한 없음)', mid);
        }
      } catch (err) { console.error('[meta-ig-media 조회 실패]', chunk.length, '개, ', err?.message || err); }
    }
    for (const { adId, postId, igMediaId } of existingPostAdIds) {
      const row = result[adId];
      const post = postId ? postInfo[postId] : null;
      const igMedia = igMediaId ? igMediaInfo[igMediaId] : null;
      if (igMedia) {
        const children = igMedia.children?.data || [];
        if (igMedia.media_type === 'CAROUSEL_ALBUM' && children.length > 1) {
          row.mediaType = 'carousel';
          row.carouselFallback = children.map(c => c.media_url || null);
          row.thumbnailUrlFallback = row.carouselFallback[0] || row.thumbnailUrlFallback;
        } else if (igMedia.media_type === 'VIDEO') {
          row.mediaType = 'video';
          row.videoUrl = igMedia.media_url || null; // IG 미디어는 media_url 자체가 재생 가능한 영상 파일입니다.
          row.thumbnailUrlFallback = igMedia.thumbnail_url || row.thumbnailUrlFallback;
        } else {
          row.thumbnailUrlFallback = igMedia.media_url || row.thumbnailUrlFallback;
        }
        if (!row.body && igMedia.caption) row.body = igMedia.caption;
      } else if (post) {
        const attachment = post.attachments?.data?.[0];
        const subAttachments = attachment?.subattachments?.data || [];
        if (subAttachments.length > 1) {
          // 캐러셀 게시물: 카드별 이미지를 모두 모읍니다.
          row.mediaType = 'carousel';
          row.carouselFallback = subAttachments.map(s => s.media?.image?.src || null);
          row.thumbnailUrlFallback = row.carouselFallback[0] || post.full_picture || row.thumbnailUrlFallback;
        } else if (attachment?.media_type === 'video_inline' || attachment?.media_type === 'video_autoplay') {
          // 영상 게시물: 실제 영상 오브젝트 ID를 알아내서, 기존 영상 처리 로직(고화질 썸네일·재생)에 그대로 태웁니다.
          const videoObjectId = attachment.target?.id;
          if (videoObjectId) { row.videoId = videoObjectId; videoIds.push(videoObjectId); row.mediaType = 'video'; }
          row.thumbnailUrlFallback = attachment.media?.image?.src || post.full_picture || row.thumbnailUrlFallback;
        } else {
          row.thumbnailUrlFallback = post.full_picture || attachment?.media?.image?.src || row.thumbnailUrlFallback;
        }
        if (!row.body && post.message) row.body = post.message;
      }
    }
    const resolvedCount = existingPostAdIds.filter(({ adId }) => result[adId]?.thumbnailUrlFallback || result[adId]?.videoUrl).length;
    console.log(`[meta-existing-post] ${existingPostAdIds.length}개 중 ${resolvedCount}개 미리보기 확보`);
  }
  // image_hash를 실제 "항상 원본 해상도"인 URL로 바꿉니다. 이게 Meta가 공식적으로 권장하는,
  // 화질이 들쭉날쭉하지 않는 유일한 방법입니다.
  const hashUrlMap = {};
  if (accountId && allImageHashes.size) {
    const hashList = [...allImageHashes];
    const acctId = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
    for (let i = 0; i < hashList.length; i += chunkSize) {
      const chunk = hashList.slice(i, i + chunkSize);
      try {
        const data = await metaGraphGet(`/${acctId}/adimages`, { hashes: JSON.stringify(chunk) });
        for (const img of data?.data || []) if (img.hash && img.url) hashUrlMap[img.hash] = img.url;
      } catch (err) { console.error('[meta-adimages 조회 실패]', chunk.length, '개 해시,', err?.message || err); }
    }
    console.log(`[meta-adimages] 해시 ${hashList.length}개 중 ${Object.keys(hashUrlMap).length}개 원본 URL 확보`);
  }
  let carouselCardsTotal = 0, carouselCardsResolved = 0;
  for (const id of Object.keys(result)) {
    const row = result[id];
    row.thumbnailUrl = (row.mainImageHash && hashUrlMap[row.mainImageHash])
      || (row.carouselHashes?.[0] && hashUrlMap[row.carouselHashes[0]])
      || row.carouselFallback?.[0]
      || row.thumbnailUrlFallback
      || null;
    if (row.carouselHashes) {
      carouselCardsTotal += row.carouselHashes.length;
      carouselCardsResolved += row.carouselHashes.filter(h => h && hashUrlMap[h]).length;
    }
    row.carouselImages = row.carouselHashes
      ? row.carouselHashes.map((h, idx) => (h && hashUrlMap[h]) || row.carouselFallback?.[idx] || null).filter(Boolean)
      : (row.carouselFallback ? row.carouselFallback.filter(Boolean) : null);
    delete row.mainImageHash; delete row.carouselHashes; delete row.thumbnailUrlFallback; delete row.carouselFallback;
  }
  if (carouselCardsTotal) console.log(`[meta-carousel] 카드 ${carouselCardsTotal}개 중 해시로 원본 확보 ${carouselCardsResolved}개, 나머지는 카드 자체 picture(600px)로 대체`);
  console.log(`[meta-creative] 요청 ${adIds.length}개 중 ${Object.keys(result).length}개 소재 정보 확보, 영상 ${videoIds.length}개`);
  // 영상 소재는 실제 재생 가능한 원본 URL과 고화질 포스터 이미지를 별도로 조회합니다.
  if (videoIds.length) {
    const videoInfo = {};
    const uniqueVideoIds = [...new Set(videoIds)];
    // 배치(ids) 방식으로 여러 영상을 한 번에 조회하면 thumbnails 같은 중첩된 목록이 제대로
    // 안 올 때가 있어, 영상 하나하나에 직접 /{video_id}/thumbnails로 개별 요청합니다.
    await mapWithConcurrency(uniqueVideoIds, 4, async vid => {
      try {
        const [videoData, thumbData] = await Promise.all([
          metaGraphGet(`/${vid}`, { fields: 'source,picture' }),
          metaGraphGet(`/${vid}/thumbnails`, { limit: '10' }).catch(err => { console.error('[meta-video-thumbnails 실패]', vid, err?.message || err); return null; }),
        ]);
        const thumbs = thumbData?.data || [];
        const best = thumbs.length ? thumbs.reduce((a, b) => (Number(b.width) || 0) > (Number(a.width) || 0) ? b : a) : null;
        console.log(`[meta-video] ${vid}: thumbnails ${thumbs.length}개 중 최대 ${best?.width || 0}px 선택`);
        videoInfo[vid] = { source: videoData?.source || null, picture: best?.uri || videoData?.picture || null };
      } catch (err) { console.error('[meta-video 조회 실패]', vid, err?.message || err); }
    });
    let videoUrlFilled = 0;
    for (const id of Object.keys(result)) {
      const row = result[id];
      if (row.videoId && videoInfo[row.videoId]) {
        row.videoUrl = videoInfo[row.videoId].source;
        row.thumbnailUrl = videoInfo[row.videoId].picture || row.thumbnailUrl; // 영상 포스터가 더 고화질입니다.
        if (row.videoUrl) videoUrlFilled++;
      }
    }
    console.log(`[meta-video] videoUrl 채워짐: ${videoUrlFilled}/${videoIds.length}`);
  }
  return result;
}

/** 네이버 광고그룹/소재 마스터를 수집합니다. */
async function naverFetchAdMasters(credentials, maxAds = Infinity) {
  const campaigns = await naverFetchCampaigns(credentials);
  const campaignNameMap = new Map(campaigns.map(c => [c.nccCampaignId, c.name]));
  const campaignTypeMap = new Map(campaigns.map(c => [c.nccCampaignId, naverCampaignTypeKo(c.campaignTp)]));
  const adgroups = [];
  await mapWithConcurrency(campaigns, 6, async c => {
    const rows = await naverApiRequest('GET', '/ncc/adgroups', { nccCampaignId: c.nccCampaignId }, credentials).catch(err => { console.error(`[naver-adgroups 실패] 캠페인="${c.name}"(${naverCampaignTypeKo(c.campaignTp)}):`, err?.message || err); return []; });
    if (Array.isArray(rows)) adgroups.push(...rows.map(a => ({ ...a, campaignName: campaignNameMap.get(c.nccCampaignId) || '', campaignType: campaignTypeMap.get(c.nccCampaignId) || '' })));
  });
  const adgroupNameMap = new Map(adgroups.map(ag => [ag.nccAdgroupId, ag.name || '']));
  // 대형 커머스 계정은 소재 목록 자체가 수만 건까지 커질 수 있습니다. 예전에는 전부 메모리에
  // 담은 뒤 naverFetchCreativeDailyMetrics()에서 slice()했기 때문에, 실제 통계 조회를 시작하기도
  // 전에 불필요한 소재 객체가 힙에 계속 남았습니다. 여기서부터 필요한 개수만 보관합니다.
  const ads = [];
  let totalAds = 0;
  await mapWithConcurrency(adgroups, 6, async ag => {
    const rows = await naverApiRequest('GET', '/ncc/ads', { nccAdgroupId: ag.nccAdgroupId }, credentials).catch(err => { console.error(`[naver-ads 실패] 캠페인="${ag.campaignName}"(${ag.campaignType}) 광고그룹="${ag.name}":`, err?.message || err); return []; });
    if (!Array.isArray(rows)) return;
    totalAds += rows.length;
    const remaining = Math.max(0, maxAds - ads.length);
    if (!remaining) return;
    for (const a of rows.slice(0, remaining)) {
      ads.push({ ...a, campaignId: ag.nccCampaignId, campaignName: ag.campaignName, campaignType: ag.campaignType, adgroupId: ag.nccAdgroupId, adgroupName: ag.name || '' });
    }
  });
  console.log(`[naver-ad-masters] 캠페인 ${campaigns.length}개 → 광고그룹 ${adgroups.length}개 → 소재 전체 ${totalAds}개${Number.isFinite(maxAds) && totalAds > ads.length ? ` / 메모리 보관 ${ads.length}개` : ''}. 유형별 캠페인 수: ${JSON.stringify(campaigns.reduce((a, c) => { const t = naverCampaignTypeKo(c.campaignTp); a[t] = (a[t] || 0) + 1; return a; }, {}))}`);
  return { ads, totalAds, adgroupNameMap };
}

/** 네이버 status/userLock 조합을 on/off/unknown으로 판정합니다.
 * userLock=true면 사용자가 명시적으로 정지시킨 것(off), status='ELIGIBLE'이면 정상 노출 중(on),
 * 그 외(심사중·삭제됨 등)는 켜짐도 꺼짐도 아닌 중간 상태(unknown)로 둡니다. */
function naverStatusToOnOff(row) {
  if (row?.userLock === true) return 'off';
  if (row?.status === 'ELIGIBLE') return 'on';
  return 'unknown';
}
/** 캠페인·광고그룹(=광고세트)·소재·키워드의 지금 현재 상태를 전부 가져옵니다.
 * 일별 성과 수집과는 별개의 가벼운 조회입니다(마스터 데이터만, 통계 호출 없음). */
async function naverFetchEntityStatuses(credentials) {
  const campaigns = await naverFetchCampaigns(credentials);
  const result = { campaign: [], adset: [], creative: [], keyword: [] };
  for (const c of campaigns) result.campaign.push({ id: c.nccCampaignId, name: c.name, status: naverStatusToOnOff(c) });
  const adgroups = [];
  // 동시 요청이 많으면 네이버가 429를 돌려줘서 3개씩만 동시에 조회합니다(예전 6개 × 소재·키워드 2개 = 12개).
  await mapWithConcurrency(campaigns, 3, async c => {
    const rows = await naverApiRequest('GET', '/ncc/adgroups', { nccCampaignId: c.nccCampaignId }, credentials).catch(() => []);
    if (Array.isArray(rows)) adgroups.push(...rows);
  });
  for (const ag of adgroups) result.adset.push({ id: ag.nccAdgroupId, name: ag.name || '', status: naverStatusToOnOff(ag) });
  await mapWithConcurrency(adgroups, 3, async ag => {
    const [adRows, kwRows] = await Promise.all([
      naverApiRequest('GET', '/ncc/ads', { nccAdgroupId: ag.nccAdgroupId }, credentials).catch(() => []),
      naverApiRequest('GET', '/ncc/keywords', { nccAdgroupId: ag.nccAdgroupId }, credentials).catch(() => []),
    ]);
    if (Array.isArray(adRows)) for (const a of adRows) result.creative.push({ id: a.nccAdId, name: a.ad?.headline || a.nccAdId, status: naverStatusToOnOff(a) });
    if (Array.isArray(kwRows)) for (const k of kwRows) result.keyword.push({ id: k.nccKeywordId, name: k.keyword || k.nccKeywordId, status: naverStatusToOnOff(k) });
  });
  return result;
}

/**
 * 네이버 '장바구니 담기'/'회원가입'/'신청·예약' 등 세부 전환 유형 시도
 * ------------------------------------------------------------
 * purchaseCcnt/purchaseConvAmt와 달리, 이 필드들은 네이버 공식 문서에 명시되어 있지
 * 않아 계정마다 지원 여부가 다를 수 있습니다. 그래서 구매/DB 동기화(위 함수)와는
 * 완전히 분리된 별도 요청으로 "조용히" 시도하고, 실패하면 그냥 0으로 두며 절대
 * 기존 구매/DB 동기화를 중단시키지 않습니다. 계정별로 한 번만 확인해서 캐싱합니다.
 */
const NAVER_FUNNEL_FIELD_CANDIDATES = {
  addToCart: ['cartCcnt', 'cartConvAmt'],
  completeRegistration: ['signUpCcnt', 'signUpConvAmt'],
  initiateCheckout: ['paymentCcnt', 'paymentConvAmt'],
};
const naverFunnelSupportCache = new Map(); // customerId -> { result: {addToCart,completeRegistration,initiateCheckout,definitive}, expiresAt: number(ms) }

/**
 * 메모리 안전장치 - 대량의 개별 API 호출이 쌓이는 계정(예: 벌크 조회가 날짜별로 안 쪼개져
 * 캠페인/키워드 하나하나를 하루씩 순차 조회하게 되는 계정)에서 실제로 서버 전체가
 * OOM으로 죽는 사고가 있었습니다. V8 힙 한계에 도달하기 전에 미리 감지해서,
 * "서버 전체가 죽는 것"이 아니라 "이 동기화 하나만 정상적으로 실패하는 것"으로 바꿉니다.
 * 이러면 다른 광고주/다른 요청은 영향을 받지 않고, 원인도 로그로 명확히 남습니다.
 *
 * (2026-12-12) Railway 메모리 상한을 2GB로 낮추면서 railway.toml의 Node 힙 한계를
 * --max-old-space-size=1400으로 맞췄습니다. 이 안전장치도 그에 맞춰 1000MB로 낮춰,
 * 실제 V8 OOM이나 컨테이너 강제 종료(로그도 못 남기고 프로세스가 죽음)에 부딪히기 전에
 * 우리 코드가 먼저 정상적으로 에러를 던질 여유를 남겨둡니다.
 */
const MEMORY_SAFETY_LIMIT_MB = 1000;
function assertMemorySafe(context) {
  const heapUsedMb = process.memoryUsage().heapUsed / 1048576;
  if (heapUsedMb > MEMORY_SAFETY_LIMIT_MB) {
    throw new Error(`메모리 사용량이 안전 한계(${MEMORY_SAFETY_LIMIT_MB}MB)를 넘어 동기화를 중단합니다(heapUsed=${heapUsedMb.toFixed(0)}MB, 지점: ${context}). 서버 전체 다운을 막기 위한 안전장치입니다 - 기간을 줄여서 다시 시도해 주세요.`);
  }
}

const naverFunnelSupportInFlight = new Map(); // customerId -> Promise (동시 호출 중복 방지용, 응답 오면 바로 제거)

/**
 * 어떤 계정은 캠페인/키워드 등을 하루 단위로 나눠서 재조회해야 합니다(벌크 조회가 날짜별로
 * 안 쪼개져서 응답하는 계정). 이런 계정에서 키워드를 2,000개까지 처리하면 2,000개 × 최대
 * 30일 = 최대 6만 번의 개별 API 호출이 발생해 메모리·시간이 감당 안 되는 사고가 있었습니다
 * (실제 발생 - heapUsed 급증). 이 플래그가 켜진 계정만 키워드 처리 개수를 크게 줄이고,
 * 정상적으로 벌크 조회가 되는 계정은 그대로 2,000개를 유지합니다.
 */
const naverNeedsDayByDayFallback = new Set(); // customerId 목록

// 긴 기간 백필(backfill)에서 소재/키워드까지 전체 기간을 다시 긁으면 커머스 계정처럼
// 소재·키워드가 수백~수천 개인 계정은 API 호출 수가 폭증합니다. 계정/캠페인 일별 성과는
// 요청한 전체 기간을 보존하되, 세부(소재/키워드) 성과는 최근 구간만 백필합니다.
// 이미 매일 자동 동기화되는 세부 데이터는 DB에 계속 누적되므로 기존 행을 지우지 않습니다.
const NAVER_DETAIL_HISTORY_DAYS = 90;
const NAVER_FALLBACK_DETAIL_HISTORY_DAYS = 30;

/**
 * 긴 동기화를 쪼개기 전에 이 계정이 timeIncrement=1을 실제로 지원하는지 가볍게 확인합니다.
 * 예전 코드는 segmentSize를 먼저 30일로 확정한 뒤 첫 구간 안에서 fallback 여부를 발견해서,
 * 막상 문제가 있는 계정도 첫 실행/서버 재시작 직후에는 끝까지 30일 구간으로 처리되는 버그가
 * 있었습니다. 커머스 대형 계정에서 6개월 이상 백필이 반복 실패하던 핵심 원인 중 하나입니다.
 */
async function naverPreflightDailyGranularity(credentials, until) {
  if (naverNeedsDayByDayFallback.has(credentials.customerId)) return true;
  const campaigns = await naverFetchCampaigns(credentials);
  const sampleIds = campaigns.map(c => c.nccCampaignId).filter(Boolean).slice(0, 5);
  if (!sampleIds.length) return false;
  const end = new Date(`${until}T00:00:00`);
  const start = new Date(end); start.setDate(start.getDate() - 6);
  const since = start.toISOString().slice(0, 10);
  const basicFields = ['impCnt', 'clkCnt', 'salesAmt'];

  for (const id of sampleIds) {
    try {
      const data = await naverApiRequest('GET', '/stats', {
        id,
        fields: JSON.stringify(basicFields),
        timeRange: JSON.stringify({ since, until }),
        timeIncrement: '1',
      }, credentials);
      const rows = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
      if (!rows.length) continue;
      const hasDates = rows.some(row => row.dateStart || row.date);
      if (!hasDates && since !== until) {
        naverNeedsDayByDayFallback.add(credentials.customerId);
        console.log(`[naver-preflight] customerId=${credentials.customerId} timeIncrement=1 미지원 확인 → 긴 동기화 10일 구간/세부 30일 모드 사용`);
        return true;
      }
      console.log(`[naver-preflight] customerId=${credentials.customerId} timeIncrement=1 일별 응답 정상`);
      return false;
    } catch (error) {
      // preflight 자체가 실패해도 본 수집을 막지는 않습니다. 본 수집에서 기존 fallback 로직이
      // 다시 판단합니다. 다만 실패 원인은 로그로 남겨 다음 진단이 가능하게 합니다.
      console.log(`[naver-preflight] id=${id} 확인 실패, 다음 캠페인으로 진행: ${error?.message || error}`);
    }
  }
  return false;
}

async function naverProbeFunnelFieldSupport(credentials, sampleId) {
  const cacheKey = credentials.customerId;
  const cached = naverFunnelSupportCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  // 캠페인/소재/키워드 여러 개가 동시에(concurrency=6) 이 함수를 호출할 때, 캐시가 없으면
  // 전부 캐시를 놓치고 동시에 같은 요청을 중복 발사합니다. '진행 중인 프로미스'를 따로 캐시해서
  // 나중에 온 호출은 새 요청 없이 먼저 시작된 요청의 결과를 같이 기다리게 합니다.
  if (naverFunnelSupportInFlight.has(cacheKey)) return naverFunnelSupportInFlight.get(cacheKey);

  const probePromise = naverProbeFunnelFieldSupportUncached(credentials, sampleId).then(outcome => {
    // (중요) 11001은 보통 일시적 오류지만, 실제로는 특정 계정에서 이 필드 조합에 대해
    // '항상' 실패하는 경우도 있었습니다(실제 발생 - 재시도해도 매번 실패). 이런 계정에서
    // 실패를 아예 캐시하지 않으면 캠페인/소재/키워드 하나하나마다 매번 새로 확인을 시도하게 되어
    // API 호출이 폭증하고 메모리 사용량이 급증하는 사고로 이어졌습니다(heapUsed 급증 확인됨).
    // 그래서 확정된(definitive) 성공 결과는 길게(24시간), 실패/불확정 결과는 짧게(3분)만
    // 캐시합니다 - 정말 일시적인 오류는 3분 뒤 자연 회복되고, 계속 실패하는 계정은 3분에 한
    // 번만 재확인해서 API 호출 폭증을 막습니다.
    const ttlMs = outcome.definitive ? 24 * 60 * 60 * 1000 : 3 * 60 * 1000;
    naverFunnelSupportCache.set(cacheKey, { result: outcome, expiresAt: Date.now() + ttlMs });
    naverFunnelSupportInFlight.delete(cacheKey);
    return outcome;
  });
  naverFunnelSupportInFlight.set(cacheKey, probePromise);
  return probePromise;
}

async function naverProbeFunnelFieldSupportUncached(credentials, sampleId) {
  // 최근 30일 범위로 한 번 확인합니다. 이 프로브는 '지원 여부 확인' 용도이므로,
  // 11001(BAD_REQUEST)은 일시 장애로 계속 재시도할 대상이 아니라 해당 필드 조합을 이 계정에서
  // 사용할 수 없다는 신호로 처리합니다. 이 프로브만은 naverApiRequestOnce를 사용해 동일한 잘못된
  // 필드 조합을 여러 번 반복 호출하지 않습니다. 필수 /stats 조회는 기존 재시도 정책을 그대로 씁니다.
  const until = new Date().toISOString().slice(0, 10);
  const sinceDate = new Date(); sinceDate.setDate(sinceDate.getDate() - 29);
  const since = sinceDate.toISOString().slice(0, 10);
  const allCandidateFields = Object.values(NAVER_FUNNEL_FIELD_CANDIDATES).flat();
  let result = { addToCart: false, completeRegistration: false, initiateCheckout: false, definitive: false };
  try {
    const data = await naverApiRequestOnce('GET', '/stats', {
      id: sampleId, fields: JSON.stringify(allCandidateFields),
      timeRange: JSON.stringify({ since, until }),
    }, credentials);
    const rows = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
    const sample = rows[0];
    if (sample) {
      for (const [key, [countField]] of Object.entries(NAVER_FUNNEL_FIELD_CANDIDATES)) {
        result[key] = Object.prototype.hasOwnProperty.call(sample, countField);
      }
      result.definitive = true;
      console.log(`[네이버 퍼널 전환 지원 확인] 장바구니담기=${result.addToCart}, 회원가입=${result.completeRegistration}, 결제시작=${result.initiateCheckout}`);
    } else {
      // 데이터가 없어서 필드 존재 여부를 판단할 수 없으므로 세부 필드를 임의로 켜지 않습니다.
      // '낙관적으로 지원'으로 간주하면 실제 미지원 계정에서 이후 모든 /stats 요청이 11001로
      // 실패할 수 있습니다. 정확한 전환 분리는 AD_CONVERSION_DETAIL 리포트가 담당합니다.
      result = { addToCart: false, completeRegistration: false, initiateCheckout: false, definitive: true };
      console.log('[네이버 퍼널 전환 지원 확인] 최근 30일 표본 데이터 없음 → 세부 /stats 필드는 사용하지 않고 전환 상세 리포트로 보정합니다.');
    }
  } catch (error) {
    if (error?.naverCode === 11001 || error?.httpStatus === 400) {
      // 이 계정/필드 조합에서는 구조적으로 지원되지 않는 것으로 확정하고 24시간 캐시합니다.
      // 같은 동기화에서 소재/키워드마다 다시 probe하지 않게 하는 것이 중요합니다.
      result = { addToCart: false, completeRegistration: false, initiateCheckout: false, definitive: true };
      console.log(`[네이버 퍼널 전환 지원 확인] 세부 /stats 필드 미지원으로 확정(code=${error?.naverCode || '-'}, status=${error?.httpStatus || '-'}) → 반복 재시도 없이 전환 상세 리포트 사용`);
    } else {
      console.log(`[네이버 퍼널 전환 지원 확인 실패] 일시 장애로 판단해 짧게 캐시합니다: ${error?.message || error}`);
    }
  }
  return result;
}

/** 네이버 /stats의 ID 묶음을 일별 행으로 정규화합니다. timeIncrement=1이 무시되는 계정은 일자별 재요청합니다. */
async function naverStatsForIdsDaily(credentials, ids, since, until) {
  if (!ids.length) return [];
  // 2026-03부터 네이버 STATS API가 구매완료 전환을 별도 필드로 제공합니다.
  // ccnt는 구매/가입/장바구니/신청·예약/기타를 모두 합친 '전체 전환수'라서
  // ccnt 자체를 DB 전환으로 저장하면 구매완료도 DB 전환에 섞이는 문제가 생깁니다.
  const PURCHASE_SPLIT_FIELDS = ['impCnt', 'clkCnt', 'salesAmt', 'ccnt', 'convAmt', 'purchaseCcnt', 'purchaseConvAmt'];
  // 장바구니 담기 등은 이 계정이 실제로 지원하는 것으로 확인된 필드만 추가로 요청합니다.
  // (미지원 필드를 섞어서 보내면 계정에 따라 요청 전체가 거부될 수 있어, 기존 구매/DB 조회와
  // 분리해 별도로 확인한 뒤에만 추가합니다.)
  const funnelSupport = await naverProbeFunnelFieldSupport(credentials, ids[0]);
  const funnelFields = Object.entries(NAVER_FUNNEL_FIELD_CANDIDATES).filter(([key]) => funnelSupport[key]).flatMap(([, fields]) => fields);
  const requestFields = [...PURCHASE_SPLIT_FIELDS, ...funnelFields];
  // 네이버 /stats는 ids(복수, 배열)로 요청하면 계정에 따라 형식 오류(11001)를 자주 일으켜서,
  // id가 하나뿐일 때는 단수 파라미터(id)로 보냅니다 - 이 형식이 훨씬 안정적으로 동작합니다.
  const idParams = ids.length === 1 ? { id: ids[0] } : { ids };
  // 진단용 집계: '전환필드 대조' 로그를 행마다 찍으면(예: 키워드 2,000개 × 최대 90일)
  // 대형 계정에서 수만 줄이 한 번의 동기화 구간 안에서 쏟아질 수 있습니다. 대량의 동기
  // console.log는 그 자체로 메모리/IO 압박 요인이 될 수 있어(실제 OOM 사고와 시점이 겹침),
  // 요약 카운트만 모아뒀다가 함수 끝에서 한 줄로만 출력합니다.
  const diag = { total: 0, same: 0, diff: 0, samples: [] };
  const fetchRange = async (rangeSince, rangeUntil) => {
    const fetchWithFields = (fields) => naverApiRequest('GET', '/stats', {
      ...idParams,
      fields: JSON.stringify(fields),
      timeRange: JSON.stringify({ since: rangeSince, until: rangeUntil }),
      timeIncrement: '1',
    }, credentials).catch(() => null);

    // 구매 전환 KPI는 purchaseCcnt/purchaseConvAmt가 실제로 내려온 응답에서만 저장합니다.
    // ccnt는 여러 전환유형의 합계라, 신규 구매 필드 요청이 실패했을 때 ccnt를 구매나 DB로
    // fallback하면 다시 같은 오분류가 발생합니다. 따라서 정확성을 우선해 동기화를 실패시키고
    // 기존 DB 값을 보존합니다. naverApiRequest 자체가 11001/5xx는 이미 최대 3회 재시도합니다.
    let data = await fetchWithFields(requestFields);
    if (!data && funnelFields.length) {
      // 혹시 퍼널 필드가 섞여서 요청 전체가 실패했을 가능성에 대비해, 필수 필드만으로 한 번 더 시도합니다.
      data = await fetchWithFields(PURCHASE_SPLIT_FIELDS);
    }
    if (!data) {
      throw new Error('네이버 구매완료 전환 필드(purchaseCcnt/purchaseConvAmt)를 조회하지 못해 정확한 전환 분류를 보장할 수 없습니다. ccnt 전체 전환값으로 대체하지 않고 동기화를 중단합니다.');
    }
    const resultRows = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
    // 진단용: ccnt(전체 전환)와 purchaseCcnt(구매 전용이라고 알려진 필드)가 항상 같은 값이면,
    // purchaseCcnt가 실제로는 '구매 전용'이 아니라 그냥 ccnt를 그대로 복사한 필드일 가능성이 있습니다.
    // (예: 브랜드검색처럼 conversionType 구분이 없는 캠페인 유형에서 이런 현상이 있을 수 있습니다)
    for (const r of resultRows) {
      if (r.ccnt !== undefined && r.purchaseCcnt !== undefined && Number(r.ccnt) > 0) {
        const same = Number(r.ccnt) === Number(r.purchaseCcnt);
        diag.total++;
        if (same) diag.same++; else diag.diff++;
        if (diag.samples.length < 3) {
          diag.samples.push(`id=${r.id || ids[0]} date=${r.dateStart || r.date} ccnt=${r.ccnt} purchaseCcnt=${r.purchaseCcnt} cartCcnt=${r.cartCcnt ?? '(미요청)'} signUpCcnt=${r.signUpCcnt ?? '(미요청)'} paymentCcnt=${r.paymentCcnt ?? '(미요청)'}`);
        }
      }
    }
    return resultRows;
  };

  const output = [];
  for (const range of splitIntoChunks(since, until, 90)) {
    const rows = await fetchRange(range.since, range.until);
    // rows가 진짜 빈 배열이면(네이버가 "이 기간엔 데이터가 없습니다"라고 정상 응답한 것) 그대로
    // 빈 결과로 처리합니다. 빈 배열에 대한 .some()은 항상 false라서, 이 케이스를 "날짜 필드가
    // 안 나뉜 것"으로 잘못 판단하면 아래 else 분기(일별 재조회, 90일마다 최대 90번의 API 호출)를
    // 데이터가 없는 기간마다 반복하게 되어 13개월 같은 긴 동기화가 시간 초과로 끊기는 원인이 됩니다.
    if (rows.length === 0) continue;
    const hasDates = rows.some(row => row.dateStart || row.date);
    if (hasDates || range.since === range.until) {
      for (const row of rows) output.push({ ...row, date: row.dateStart || row.date || range.since });
    } else {
      // 일부 계정은 timeIncrement를 무시하고 기간 합계를 돌려주므로, 정확한 기간 필터를 위해 일자별로 재조회합니다.
      naverNeedsDayByDayFallback.add(credentials.customerId);
      let d = new Date(`${range.since}T00:00:00`);
      const end = new Date(`${range.until}T00:00:00`);
      let dayIndex = 0;
      while (d <= end) {
        assertMemorySafe(`일자별 재조회 (id=${ids[0]})`);
        dayIndex++;
        // 캠페인 630행 처리만으로 힙이 2.7GB까지 튄 사고의 정확한 지점을 다음번엔 바로
        // 찾을 수 있도록, 이 하나의 id를 30일 재조회하는 동안에도 10일마다 힙을 찍습니다.
        if (dayIndex % 10 === 0) {
          const m = process.memoryUsage();
          console.log(`[메모리 세부] id=${ids[0]} 일자별 재조회 ${dayIndex}일째 - heapUsed=${(m.heapUsed / 1048576).toFixed(0)}MB`);
        }
        const day = d.toISOString().slice(0, 10);
        const dailyRows = await fetchRange(day, day);
        for (const row of dailyRows) output.push({ ...row, date: row.dateStart || row.date || day });
        d.setDate(d.getDate() + 1);
        await new Promise(r => setTimeout(r, 120));
      }
    }
  }
  if (diag.total > 0) {
    console.log(`[네이버 전환필드 대조 요약] id=${ids[0]}${ids.length > 1 ? ` 외 ${ids.length - 1}개` : ''} 총 ${diag.total}행 중 ccnt=purchaseCcnt 동일 ${diag.same}건, 다름(정상 분리) ${diag.diff}건. 예시: ${diag.samples.join(' | ') || '없음'}`);
  }
  return output;
}

/**
 * 네이버 /stats 전환을 HOWTOM의 DB 전환/구매 전환으로 분리합니다.
 *
 * 중요:
 * - purchaseCcnt = 구매완료(Purchase) 전환 건수
 * - purchaseConvAmt = 구매완료 전환값
 * - ccnt = 구매/가입/장바구니/신청·예약 등 여러 conversionType이 섞인 "전체 전환"
 *
 * 따라서 ccnt 또는 (ccnt - purchaseCcnt)를 DB(Lead)로 추정하면 안 됩니다.
 * /stats 응답에는 Lead 전용 필드가 없으므로, Lead는 AD_CONVERSION/DETAIL의
 * conversionType=lead를 명시적으로 수집하기 전까지 0으로 둡니다.
 * Purchase 필드가 없는 구형 응답에서도 ccnt로 구매를 추정하지 않습니다.
 */
function splitNaverConversions(row) {
  const hasField = (name) => row != null && Object.prototype.hasOwnProperty.call(row, name) && row[name] !== null && row[name] !== undefined && row[name] !== '';
  const numOrZero = (name) => hasField(name) ? Math.max(0, Number(row[name] || 0) || 0) : 0;

  const totalConversions = numOrZero('ccnt');
  const purchases = numOrZero('purchaseCcnt');
  const revenue = numOrZero('purchaseConvAmt');
  // 장바구니 담기/회원가입/결제시작은 계정마다 지원 여부가 달라, 필드가 실제로 응답에
  // 있을 때만 값을 채웁니다(naverProbeFunnelFieldSupport에서 미지원으로 확인되면
  // 애초에 요청 필드에 안 들어가 있어서 항상 0으로 정직하게 남습니다).
  const addToCart = numOrZero('cartCcnt');
  const completeRegistration = numOrZero('signUpCcnt');
  const initiateCheckout = numOrZero('paymentCcnt');
  // 구매/장바구니/회원가입/결제시작을 뺀 나머지("남은 전환")가 있습니다. 이 나머지를
  // 무조건 DB(리드)로 단정하면 안 됩니다 - 특히 이 계정에서 세부 전환 필드(cartCcnt 등)
  // 자체를 확인할 수 없는 시점(대표적으로 "오늘": 확정 리포트가 아직 없고 /stats 세부
  // 필드도 이 계정이 지원 안 함)에는 그 나머지가 진짜 리드인지, 아직 분류 못 한 장바구니/
  // 회원가입인지 알 수 없습니다. 그래서 세부 필드가 응답에 하나라도 실제로 있었을 때만
  // (=이 계정에서 최소한 일부 세부 분류가 확인된 상태) 나머지를 DB로 인정하고, 세부 필드가
  // 전혀 없었다면(이 계정은 확인 불가) 그 나머지는 '미확인' 전환으로 따로 집계합니다.
  const funnelFieldsConfirmed = hasField('cartCcnt') || hasField('signUpCcnt') || hasField('paymentCcnt');
  const remainder = Math.max(0, totalConversions - purchases - addToCart - completeRegistration - initiateCheckout);
  const dbCount = funnelFieldsConfirmed ? remainder : 0;
  const unconfirmed = funnelFieldsConfirmed ? 0 : remainder;
  return { dbCount, purchases, revenue, addToCart, completeRegistration, initiateCheckout, unconfirmed };
}

async function naverFetchCreativeDailyMetrics(credentials, since, until) {
  // 예전엔 상위 300개로 제한했지만, 이 캠페인·소재가 많은 계정에서 순서상 300번째 밖으로
  // 밀려난 캠페인의 소재가 통째로 누락되는 문제가 있었습니다. 키워드(수만 개 단위)와 달리
  // 소재는 보통 수백~수천 개 수준이라 2000개까지 수집합니다. 다만 목록 전체를 먼저 메모리에
  // 올리지 않고 naverFetchAdMasters 단계에서부터 이 cap만 보관합니다.
  const creativeCap = naverNeedsDayByDayFallback.has(credentials.customerId) ? 150 : 2000;
  const { ads, totalAds } = await naverFetchAdMasters(credentials, creativeCap);
  if (totalAds > creativeCap) console.log(`[naver-ad-masters 경고] 소재가 ${totalAds}개라 ${creativeCap}개까지만 수집합니다${creativeCap < 2000 ? '(이 계정은 일자별 재조회가 필요해 안전을 위해 더 적게 제한)' : ''}. 초과분은 누락될 수 있습니다.`);
  const master = new Map(ads.map(a => [a.nccAdId, a]));
  const rows = [];
  await mapWithConcurrency(ads, 6, async ad => {
    const stats = await naverStatsForIdsDaily(credentials, [ad.nccAdId], since, until);
    for (const row of stats) {
      const adId = row.id || row.nccAdId || ad.nccAdId;
      if (!master.has(adId)) continue;
      const conversions = splitNaverConversions(row);
      rows.push({
        date: row.date,
        campaignId: ad.campaignId || '',
        campaignName: ad.campaignName || '',
        campaignType: ad.campaignType || '',
        adgroupId: ad.adgroupId || '',
        adgroupName: ad.adgroupName || '',
        adId,
        adName: ad.ad?.headline || ad.ad?.description || adId,
        impressions: Number(row.impCnt || 0),
        clicks: Number(row.clkCnt || 0),
        spend: Number(row.salesAmt || 0),
        dbCount: conversions.dbCount,
        purchases: conversions.purchases,
        revenue: conversions.revenue,
        addToCart: conversions.addToCart,
        completeRegistration: conversions.completeRegistration,
        initiateCheckout: conversions.initiateCheckout,
        unconfirmed: conversions.unconfirmed,
        thumbnailUrl: null,
        mediaType: 'text', // 네이버 파워링크는 이미지/영상 없이 제목+설명 텍스트로만 구성된 키워드 기반 소재입니다.
        title: ad.ad?.headline || '',
        body: ad.ad?.description || '',
        description: '',
        cta: '',
      });
    }
  });
  return rows;
}

/** 네이버 캠페인 유형(campaignTp)을 한글로 바꿔줍니다. */
function naverCampaignTypeKo(tp) {
  const map = { WEB_SITE: '파워링크', SHOPPING: '쇼핑검색', POWER_CONTENTS: '파워컨텐츠', BRAND_SEARCH: '브랜드검색', PLACE: '플레이스' };
  return map[tp] || tp || '';
}

/** 이 광고주의 네이버 키워드 성과를 오늘(한국 시간) 이미 받아 저장했는지 확인합니다. 확인에 실패하면 받는 쪽으로 둡니다. */
async function naverKeywordsCollectedToday(tenantId, advertiserId) {
  try {
    const r = await pgPool.query(NAVER_KEYWORDS_COLLECTED_TODAY_SQL, [tenantId, advertiserId]);
    return r.rows.length > 0;
  } catch (error) {
    console.error('[naver-sync] 키워드 수집 여부 확인 실패 - 다시 받습니다:', error?.message || error);
    return false;
  }
}

async function naverFetchKeywordDailyMetrics(credentials, since, until) {
  const campaigns = await naverFetchCampaigns(credentials);
  const campaignNameMap = new Map(campaigns.map(c => [c.nccCampaignId, c.name]));
  const campaignTypeMap = new Map(campaigns.map(c => [c.nccCampaignId, naverCampaignTypeKo(c.campaignTp)]));
  const adgroups = [];
  await mapWithConcurrency(campaigns, 6, async c => {
    const rows = await naverApiRequest('GET', '/ncc/adgroups', { nccCampaignId: c.nccCampaignId }, credentials).catch(err => { console.error('[naver-adgroups 실패]', c.nccCampaignId, err?.message || err); return []; });
    if (Array.isArray(rows)) adgroups.push(...rows);
  });
  const adgroupCampaignMap = new Map(adgroups.map(a => [a.nccAdgroupId, a.nccCampaignId]));
  const adgroupNameMap = new Map(adgroups.map(a => [a.nccAdgroupId, a.name || '']));

  // 핵심 메모리 수정: 예전 코드는 모든 광고그룹의 모든 키워드 객체를 keywords[]에 먼저 담고
  // 마지막에 slice(0, 2000)했습니다. 커머스 계정은 키워드 원본 목록만 수만~수십만 건이 될 수
  // 있어 실제로 쓰지도 않을 객체가 장기 동기화 내내 힙을 점유했습니다. 이제 필요한 cap만 보관하고,
  // 전체 개수/광고그룹 보유 여부/캠페인별 개수는 숫자와 Set으로만 집계합니다.
  const keywordCap = naverNeedsDayByDayFallback.has(credentials.customerId) ? 150 : 2000;
  const selected = [];
  let totalKeywordCount = 0;
  const adgroupsWithKeyword = new Set();
  const keywordCountByCampaign = new Map();
  await mapWithConcurrency(adgroups.map(a => a.nccAdgroupId).filter(Boolean), 6, async agid => {
    const rows = await naverApiRequest('GET', '/ncc/keywords', { nccAdgroupId: agid }, credentials).catch(err => { console.error('[naver-keywords 목록 실패]', agid, err?.message || err); return []; });
    if (!Array.isArray(rows)) return;
    if (rows.length) adgroupsWithKeyword.add(agid);
    totalKeywordCount += rows.length;
    const campaignId = adgroupCampaignMap.get(agid) || '';
    keywordCountByCampaign.set(campaignId, (keywordCountByCampaign.get(campaignId) || 0) + rows.length);
    const remaining = Math.max(0, keywordCap - selected.length);
    if (remaining) selected.push(...rows.slice(0, remaining));
  });
  console.log(`[naver-keywords] 캠페인 ${campaigns.length}개 → 광고그룹 ${adgroups.length}개 → 키워드 전체 ${totalKeywordCount}개 / 통계 수집 ${selected.length}개`);

  const byType = new Map();
  const adgroupCountByCampaign = new Map();
  for (const a of adgroups) adgroupCountByCampaign.set(a.nccCampaignId, (adgroupCountByCampaign.get(a.nccCampaignId) || 0) + 1);
  for (const c of campaigns) {
    const tp = naverCampaignTypeKo(c.campaignTp) || c.campaignTp || '(알수없음)';
    const cur = byType.get(tp) || { campaigns: 0, adgroups: 0, keywords: 0 };
    cur.campaigns++;
    cur.adgroups += adgroupCountByCampaign.get(c.nccCampaignId) || 0;
    cur.keywords += keywordCountByCampaign.get(c.nccCampaignId) || 0;
    byType.set(tp, cur);
  }
  for (const [tp, v] of byType) console.log(`[naver-keywords] 유형=${tp} 캠페인${v.campaigns}개 광고그룹${v.adgroups}개 키워드${v.keywords}개`);
  if (totalKeywordCount > keywordCap) console.log(`[naver-keywords 경고] 키워드가 ${totalKeywordCount}개라 ${keywordCap}개까지만 통계를 수집합니다${keywordCap < 2000 ? '(이 계정은 일자별 재조회가 필요해 안전을 위해 더 적게 제한)' : ''}. 초과분은 누락될 수 있습니다.`);

  const result = [];
  await mapWithConcurrency(selected, 6, async kw => {
    const adgroupId = kw.nccAdgroupId || '';
    const campaignId = adgroupCampaignMap.get(adgroupId) || '';
    const stats = await naverStatsForIdsDaily(credentials, [kw.nccKeywordId], since, until);
    for (const row of stats) {
      const keywordId = row.id || row.nccKeywordId || kw.nccKeywordId;
      const conversions = splitNaverConversions(row);
      result.push({
        date: row.date,
        campaignId,
        campaignName: campaignNameMap.get(campaignId) || '',
        campaignType: campaignTypeMap.get(campaignId) || '',
        adgroupId,
        adgroupName: adgroupNameMap.get(adgroupId) || '',
        keywordId,
        keyword: kw.keyword || keywordId,
        impressions: Number(row.impCnt || 0),
        clicks: Number(row.clkCnt || 0),
        spend: Number(row.salesAmt || 0),
        dbCount: conversions.dbCount,
        purchases: conversions.purchases,
        revenue: conversions.revenue,
        addToCart: conversions.addToCart,
        completeRegistration: conversions.completeRegistration,
        initiateCheckout: conversions.initiateCheckout,
        unconfirmed: conversions.unconfirmed,
      });
    }
  });

  // 쇼핑검색·브랜드검색 등 키워드 자체가 없는 광고그룹은 광고그룹 전체를 대체 항목으로 표시합니다.
  // 네이버 API가 "키워드 ID" 단위 조회에서만 purchaseCcnt를 정확히 주고, 광고그룹 ID 단위
  // 조회에서는 이 필드가 부정확하거나 항상 0으로 올 수 있다는 사례가 있어(커뮤니티 보고),
  // 실제 원본 응답을 진단 로그로 남겨서 다음 동기화 때 정확한 원인을 확인합니다.
  const adgroupsWithoutKeyword = adgroups.filter(a => a.nccAdgroupId && !adgroupsWithKeyword.has(a.nccAdgroupId)).slice(0, 150);
  let adgroupLevelDiagLogged = 0;
  await mapWithConcurrency(adgroupsWithoutKeyword, 6, async ag => {
    const campaignId = ag.nccCampaignId || '';
    const stats = await naverStatsForIdsDaily(credentials, [ag.nccAdgroupId], since, until);
    if (adgroupLevelDiagLogged < 20) {
      for (const row of stats) {
        if (Number(row.salesAmt || 0) > 0) {
          adgroupLevelDiagLogged++;
          console.log(`[naver-adgroup-level-진단] 광고그룹="${ag.name}"(${campaignTypeMap.get(campaignId) || '유형미상'}) date=${row.date} salesAmt=${row.salesAmt} ccnt=${row.ccnt} purchaseCcnt=${row.purchaseCcnt} purchaseConvAmt=${row.purchaseConvAmt}`);
        }
      }
    }
    for (const row of stats) {
      const conversions = splitNaverConversions(row);
      result.push({
        date: row.date,
        campaignId,
        campaignName: campaignNameMap.get(campaignId) || '',
        campaignType: campaignTypeMap.get(campaignId) || '',
        adgroupId: ag.nccAdgroupId,
        adgroupName: ag.name || '',
        keywordId: ag.nccAdgroupId,
        keyword: `${ag.name || '광고그룹'} (광고그룹 전체)`,
        impressions: Number(row.impCnt || 0),
        clicks: Number(row.clkCnt || 0),
        spend: Number(row.salesAmt || 0),
        dbCount: conversions.dbCount,
        purchases: conversions.purchases,
        revenue: conversions.revenue,
        addToCart: conversions.addToCart,
        completeRegistration: conversions.completeRegistration,
        initiateCheckout: conversions.initiateCheckout,
        unconfirmed: conversions.unconfirmed,
      });
    }
  });
  return result;
}

/** 구글/카카오 등 미구현 커넥터는 데이터를 0으로 가장하지 않고 명시적으로 미구현 상태를 반환합니다. */
const KEYWORD_CAPABLE_CHANNELS = ['naver', 'google', 'kakao'];
const IMPLEMENTED_METRIC_CHANNELS = new Set(['meta', 'naver', 'google', 'kakao']);
// 쇼핑몰 채널: 광고 성과 집계에서 분리합니다.
// 같은 구매가 광고 플랫폼과 쇼핑몰에 각각 잡혀 매출이 중복되는 것을 방지합니다.
const STORE_CHANNELS = new Set(['cafe24', 'naver_store']);
const AD_CHANNELS_EXCLUDE_CLAUSE = `AND channel NOT IN ('cafe24','naver_store')`;

/* ========================================================================
   네이버 검색광고 API 연동
   -----------------------------------------------------------------------
   Meta와 달리, 네이버는 광고주마다 CUSTOMER_ID/API Key/Secret Key가 전부 다릅니다
   (대행사 계정 하나로 여러 광고주를 조회하는 구조가 아님). 그래서 이 값들은
   Railway 환경변수가 아니라 광고주별로 DB(advertisers[].accounts[])에 저장합니다.
   인증은 OAuth 토큰이 아니라 매 요청마다 HMAC-SHA256 서명을 직접 만들어 보냅니다.
   ======================================================================== */
const NAVER_API_BASE = 'https://api.searchad.naver.com';

// ── 카페24 (Cafe24) API ───────────────────────────────────────────────────────
// 인증: client_credentials (mall_id + client_id + client_secret → access_token 자동 발급)
// 토큰은 2시간 유효 → 매 동기화 시 새로 발급합니다.
/** mallId SSRF 방지: 영문소문자·숫자·하이픈만, cafe24api.com 호스트만 허용 */
function validateCafe24MallId(mallId) {
  if (!/^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/.test(mallId)) throw new Error('쇼핑몰 ID 형식이 올바르지 않습니다(영문 소문자·숫자·하이픈, 최대 40자).');
  return `${mallId}.cafe24api.com`;
}

/** 카페24 client_credentials 토큰 발급
 * ※ 참고: 카페24 Admin API는 공식적으로 Authorization Code OAuth를 권장합니다.
 *   client_credentials는 제한된 범위(shop 정보·통계)에서만 동작할 수 있으며,
 *   실제 주문 데이터 접근은 관리자 승인 OAuth 흐름이 필요할 수 있습니다.
 *   공식 가이드: https://apidocs.cafe24.com/ko/docs/guide/oauth2-authentication */
async function cafe24GetAccessToken(mallId, clientId, clientSecret) {
  const host = validateCafe24MallId(mallId); // SSRF 검증
  const cred = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`https://${host}/api/v2/oauth/token`, {
    method: 'POST',
    headers: { 'Authorization': `Basic ${cred}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=mall.read_order,mall.read_analytics',
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `카페24 토큰 발급 실패 (${res.status})`);
  }
  return { token: data.access_token, host };
}

/**
 * 카페24 일별 주문 집계 — 결제완료 주문만, 페이지별 처리(메모리 누적 없음)
 * 집계 기준: 주문일, 결제완료(paid/confirmed) 상태, KRW 기준 실결제금액
 */
const CAFE24_PAID_STATUSES = new Set(['paid', 'prepared_product', 'preparing_product', 'prepared_shipping', 'shipping', 'shipped', 'waiting_confirm', 'confirmed']);
async function cafe24FetchDailyOrders(mallId, clientId, clientSecret, since, until) {
  const { token, host } = await cafe24GetAccessToken(mallId, clientId, clientSecret);
  const byDate = new Map();
  let offset = 0;
  const PAGE_SIZE = 200;
  // 페이지별 집계·저장(메모리에 전체 누적 없음)
  while (true) {
    const url = new URL(`https://${host}/api/v2/admin/orders`);
    url.searchParams.set('start_date', since);
    url.searchParams.set('end_date', until);
    url.searchParams.set('order_date_type', 'order');
    url.searchParams.set('limit', String(PAGE_SIZE));
    url.searchParams.set('offset', String(offset));
    const res = await fetch(url.toString(), {
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || `카페24 주문 조회 실패 (${res.status})`);
    const batch = data.orders || [];
    if (!Array.isArray(batch)) throw new Error('카페24 API 응답 형식이 올바르지 않습니다(orders 필드 없음).');
    // 결제완료 주문만 집계
    for (const o of batch) {
      const orderStatus = String(o.order_status || o.status || '').toLowerCase();
      const payStatus = String(o.payment_status || '').toLowerCase();
      // 취소·환불·미결제 제외
      if (orderStatus.includes('cancel') || orderStatus.includes('refund') || orderStatus.includes('return') || payStatus === 'unpaid') continue;
      if (!CAFE24_PAID_STATUSES.has(orderStatus) && !CAFE24_PAID_STATUSES.has(payStatus)) continue;
      const date = (o.order_date || '').slice(0, 10);
      if (!date) continue;
      // 실결제금액(actual_payment_amount) 우선, 없으면 total_amount — 추정이므로 명시
      const amount = o.actual_payment_amount != null
        ? Number(o.actual_payment_amount)
        : o.total_amount != null ? Number(o.total_amount) : null;
      if (amount === null || amount < 0) continue; // 필수 필드 없으면 저장 안 함
      const cur = byDate.get(date) || { date, purchases: 0, revenue: 0 };
      cur.purchases += 1;
      cur.revenue += amount;
      byDate.set(date, cur);
    }
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return [...byDate.values()];
}

async function cafe24TestConnection(mallId, clientId, clientSecret) {
  const { token, host } = await cafe24GetAccessToken(mallId, clientId, clientSecret);
  const res = await fetch(`https://${host}/api/v2/admin/store`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `카페24 연결 실패 (${res.status})`);
  return { mallName: data.store?.shop_name || mallId, status: 'connected' };
}

// ── 네이버 스마트스토어 (Commerce API) ───────────────────────────────────────
// 인증: application_id + application_secret → Bearer access_token
// API: https://api.commerce.naver.com/external/
const NAVER_COMMERCE_BASE = 'https://api.commerce.naver.com/external';

async function naverStoreGetAccessToken(clientId, clientSecret) {
  const cred = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`${NAVER_COMMERCE_BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: { 'Authorization': `Basic ${cred}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&type=SELLER',
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.message || data.error_description || `네이버 스마트스토어 토큰 발급 실패 (${res.status})`);
  }
  return data.access_token;
}

async function naverStoreFetchDailyStats(clientId, clientSecret, since, until) {
  const token = await naverStoreGetAccessToken(clientId, clientSecret);
  // 채널별 판매 통계: 일별 주문 건수 + 결제금액
  const url = new URL(`${NAVER_COMMERCE_BASE}/v1/seller-stats/channel-groups/all/order-stats`);
  url.searchParams.set('from', since);
  url.searchParams.set('to', until);
  url.searchParams.set('timeUnitType', 'DAY');
  const res = await fetch(url.toString(), {
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const data = await res.json();
  if (!res.ok) {
    // fallback: 채널그룹 없이 전체 판매 통계 시도
    const url2 = new URL(`${NAVER_COMMERCE_BASE}/v1/seller-stats/order-stats`);
    url2.searchParams.set('from', since);
    url2.searchParams.set('to', until);
    url2.searchParams.set('timeUnitType', 'DAY');
    const res2 = await fetch(url2.toString(), {
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const data2 = await res2.json();
    if (!res2.ok) throw new Error(data2.message || `네이버 스마트스토어 통계 조회 실패 (${res2.status})`);
    return mapNaverStoreStats(data2);
  }
  return mapNaverStoreStats(data);
}

function mapNaverStoreStats(data) {
  const rows = data.data || data.statList || data.items || [];
  return rows.map(row => ({
    date: row.date || row.baseDate || row.statisticDate || '',
    purchases: Number(row.orderCount || row.payCount || row.purchaseCount || 0),
    revenue: Number(row.paymentAmount || row.totalPaymentAmount || row.saleAmount || 0),
  })).filter(r => r.date);
}

async function naverStoreTestConnection(clientId, clientSecret) {
  const token = await naverStoreGetAccessToken(clientId, clientSecret);
  const res = await fetch(`${NAVER_COMMERCE_BASE}/v1/seller/info`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || `네이버 스마트스토어 연결 실패 (${res.status})`);
  return { sellerName: data.sellerName || data.name || '스토어', status: 'connected' };
}

function naverSignature(timestamp, method, uri, secretKey) {
  const message = `${timestamp}.${method}.${uri}`;
  return crypto.createHmac('sha256', secretKey).update(message).digest('base64');
}

async function naverApiRequestOnce(method, uri, params, credentials, body) {
  const { customerId, apiKey, secretKey } = credentials;
  const timestamp = String(Date.now());
  const signature = naverSignature(timestamp, method, uri, secretKey);
  const url = new URL(`${NAVER_API_BASE}${uri}`);
  // 예전엔 GET일 때만 쿼리 파라미터를 URL에 붙였는데, 네이버 API는 PUT 요청에도
  // fields 파라미터가 반드시 있어야 합니다(없으면 'Required request parameter fields
  // is not present'로 거절됩니다) - method 조건 없이 항상 붙이도록 고칩니다.
  for (const [key, value] of Object.entries(params || {})) {
    // ids처럼 배열 값은 JSON 문자열 하나가 아니라, 같은 이름의 파라미터를 여러 개
    // 반복해서 보내야 합니다 (예: ?ids=A&ids=B). fields/timeRange 같은 JSON 문자열은 그대로 둡니다.
    if (Array.isArray(value)) {
      for (const v of value) url.searchParams.append(key, v);
    } else {
      url.searchParams.set(key, value);
    }
  }
  const res = await fetch(url.toString(), {
    method,
    headers: {
      'X-Timestamp': timestamp,
      'X-API-KEY': apiKey,
      'X-Customer': String(customerId),
      'X-Signature': signature,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // 비밀키는 로그에 남기지 않고, 진단에 필요한 나머지 정보만 서버 콘솔에 남깁니다.
    console.error('[naver-api-error]', {
      uri, status: res.status, serverTime: timestamp, customerId,
      apiKeyPrefix: apiKey ? apiKey.slice(0, 8) : null,
      naverResponse: data,
    });
    const err = new Error(`${data?.title || data?.message || `Naver API HTTP ${res.status}`}${data?.code ? ` (code: ${data.code})` : ''} · status ${res.status}`);
    err.naverCode = data?.code;
    err.httpStatus = res.status;
    throw err;
  }
  return data;
}

/**
 * 네이버 stats API는 파라미터가 정확해도 간헐적으로(네이버 측에서도 인지하고 있는 불안정 이슈)
 * code 11001("잘못된 파라미터 형식입니다")을 랜덤하게 반환하는 경우가 있습니다.
 * (naver/searchad-apidoc GitHub 이슈 #1295, #1300 등에서 동일 증상 다수 보고됨)
 * 그래서 이 코드가 뜨면 잠깐 대기 후 최대 3번까지 자동으로 재시도합니다.
 */
async function naverApiRequest(method, uri, params, credentials, body, attempt = 1) {
  try {
    return await naverApiRequestOnce(method, uri, params, credentials, body);
  } catch (error) {
    // 429(요청 수 초과)도 잠깐 쉬었다 다시 시도합니다. 예전엔 바로 실패 처리돼서, 큰 계정 동기화가
    // 겹칠 때 광고그룹별 소재·키워드 상태 조회가 무더기로 빠졌습니다(2026-12-17 로그 수백 건).
    const tooMany = error.httpStatus === 429;
    const retryable = error.naverCode === 11001 || (error.httpStatus >= 500) || tooMany;
    if (retryable && attempt < 3) {
      await new Promise(r => setTimeout(r, (tooMany ? 1500 : 800) * attempt + Math.floor(Math.random() * 300)));
      return naverApiRequest(method, uri, params, credentials, body, attempt + 1);
    }
    throw error;
  }
}

async function naverFetchCampaigns(credentials) {
  const data = await naverApiRequest('GET', '/ncc/campaigns', {}, credentials);
  return Array.isArray(data) ? data : [];
}

/**
 * items를 하나씩(one-by-one) 처리하되, 최대 concurrency개까지는 동시에 실행합니다.
 * 네이버 /stats는 "여러 id를 한 요청에 묶으면" 형식 오류가 나서 개별 요청이 필수인데,
 * 이 함수로 "개별 요청 여러 개를 동시에" 보내 순수 순차 처리보다 훨씬 빠르게 만듭니다.
 */
async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function runNext() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, runNext));
  return results;
}

/** 92일 제한이 있어 기간을 나눠서 요청합니다. */
function splitIntoChunks(since, until, maxDays) {
  const chunks = [];
  let start = new Date(`${since}T00:00:00`);
  const end = new Date(`${until}T00:00:00`);
  while (start <= end) {
    const chunkEnd = new Date(start);
    chunkEnd.setDate(chunkEnd.getDate() + maxDays - 1);
    const actualEnd = chunkEnd > end ? end : chunkEnd;
    chunks.push({ since: start.toISOString().slice(0, 10), until: actualEnd.toISOString().slice(0, 10) });
    start = new Date(actualEnd); start.setDate(start.getDate() + 1);
  }
  return chunks;
}

/** 계정(고객) 전체의 일별 성과를 캠페인 단위로 조회해 날짜별로 합산합니다. */
/**
 * StatReport(대용량 보고서) API — /stats(빠른 조회용)가 계정별로 형식 오류를 자주 일으켜서,
 * 정기 자동 수집에는 이 방식을 대신 사용합니다: 보고서 생성 요청 → 완료될 때까지 상태 확인 →
 * 완성되면 받은 다운로드 URL에서 탭 구분 파일을 받아 직접 파싱합니다.
 */
async function naverCreateStatReport(credentials, reportTp, statDt) {
  return naverApiRequest('POST', '/stat-reports', {}, credentials, { reportTp, statDt });
}
async function naverGetStatReport(credentials, reportJobId) {
  return naverApiRequest('GET', `/stat-reports/${reportJobId}`, {}, credentials);
}
/** 보고서가 완성될 때까지 몇 초 간격으로 최대 20회(약 1분) 상태를 확인합니다. */
async function naverWaitForStatReport(credentials, reportJobId) {
  for (let i = 0; i < 20; i++) {
    const report = await naverGetStatReport(credentials, reportJobId);
    const status = report?.status;
    if (status === 'BUILT' || report?.downloadUrl) return report;
    if (status === 'REG_ERROR' || status === 'ERROR') throw new Error(`네이버 보고서 생성 실패 (status: ${status})`);
    await new Promise(r => setTimeout(r, 3000));
  }
  throw new Error('네이버 보고서 생성이 시간 내에 끝나지 않았습니다.');
}
/** 완성된 보고서 파일(탭 구분, 헤더 없음)을 다운로드해 배열의 배열로 파싱합니다. */
async function naverDownloadStatReportRows(downloadUrl, credentials) {
  const { customerId, apiKey, secretKey } = credentials;
  const timestamp = String(Date.now());
  const urlObj = new URL(downloadUrl.startsWith('http') ? downloadUrl : `${NAVER_API_BASE}${downloadUrl}`);
  const signature = naverSignature(timestamp, 'GET', urlObj.pathname, secretKey);
  const res = await fetch(urlObj.toString(), {
    headers: { 'X-Timestamp': timestamp, 'X-API-KEY': apiKey, 'X-Customer': String(customerId), 'X-Signature': signature },
  });
  if (!res.ok) throw new Error(`네이버 보고서 파일 다운로드 실패 (status ${res.status})`);
  let text = await res.text();
  // gzip으로 압축되어 오는 경우를 대비합니다.
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('gzip') || urlObj.pathname.endsWith('.gz')) {
    const buf = Buffer.from(text, 'binary');
    text = zlib.gunzipSync(buf).toString('utf8');
  }
  return text.split('\n').filter(Boolean).map(line => line.split('\t'));
}

/**
 * StatReport(대용량 보고서) 방식으로 일별 계정 성과를 가져옵니다. /stats가 계정마다
 * 형식 오류를 일으키는 문제를 피하기 위한 대안입니다. 정확한 컬럼 순서는 공식 문서에서
 * 확인이 어려워, 처음 몇 줄을 서버 로그에 남겨 실제 값을 보고 빠르게 맞출 수 있게 합니다.
 */
/** 진단(probe)용: 리포트 원본 행을 컬럼 번호와 함께 로그로 출력합니다. */
function naverProbePrintReportSample(rows) {
  const columns = rows.length ? Object.keys(rows[0]) : [];
  console.log(`[naver-report-sample] AD_CONVERSION_DETAIL 컬럼 개수: ${columns.length}, 전체 ${rows.length}행`);
  // 행 하나를 한 줄로 출력해야 여러 행이 뒤섞여 보이지 않습니다.
  rows.slice(0, 8).forEach((r, i) => {
    const values = columns.map(c => r[c]);
    console.log(`[naver-report-sample] ROW${i} | ${values.map((v, idx) => `[${idx}]${v}`).join(' | ')}`);
  });
  // 'purchase', 'add_to_cart' 같은 전환 유형 문자열이 들어있는 컬럼 번호를 자동으로 찾습니다.
  const KNOWN_TYPES = ['purchase', 'add_to_cart', 'sign_up', 'lead', 'application', 'reservation', 'schedule', 'other'];
  for (const c of columns) {
    const values = rows.map(r => String(r[c] ?? ''));
    if (values.some(v => KNOWN_TYPES.includes(v))) {
      const dist = {};
      for (const v of values) dist[v] = (dist[v] || 0) + 1;
      console.log(`[naver-report-sample] ★ 전환유형 컬럼 발견: 인덱스 [${c}] · 값 분포 ${JSON.stringify(dist)}`);
    }
  }
  return rows;
}

async function naverFetchDailyMetricsViaReport(credentials, since, until, options = {}) {
  if (options.probeOnly) {
    const created = await naverCreateStatReport(credentials, 'AD_CONVERSION_DETAIL', `${since}T00:00:00Z`);
    const reportJobId = created?.reportJobId || created?.id;
    if (!reportJobId) throw new Error(`네이버 보고서 생성 응답에 reportJobId가 없습니다: ${JSON.stringify(created)}`);
    const finished = await naverWaitForStatReport(credentials, reportJobId);
    if (!finished?.downloadUrl) throw new Error('네이버 보고서가 완료됐지만 다운로드 URL이 없습니다.');
    const rows = await naverDownloadStatReportRows(finished.downloadUrl, credentials);
    return naverProbePrintReportSample(rows);
  }

  // AD_CONVERSION_DETAIL은 하루짜리 보고서입니다. 예전 구현은 최대 31일 원본 TSV를 모두 rows[]에
  // 누적하고, 광고/키워드 전체 ID 조합까지 Map으로 만든 뒤에야 필요한 캠페인/소재/키워드 값만
  // 뽑았습니다. 커머스 대형 계정에서는 이 불필요한 원본+세부 Map이 수 GB로 커져 V8 OOM이
  // 발생했습니다. 이제 하루씩 즉시 읽고, 현재 동기화가 실제로 필요로 하는 ID만 레벨별로 집계합니다.
  const REPORT_MAX_DAYS = 31;
  const endDate = new Date(`${until}T00:00:00`);
  const startDate = new Date(`${since}T00:00:00`);
  const dayList = [];
  for (let d = new Date(endDate); d >= startDate && dayList.length < REPORT_MAX_DAYS; d.setDate(d.getDate() - 1)) {
    dayList.push(d.toISOString().slice(0, 10));
  }
  dayList.reverse();

  const campaignIds = options.campaignIds instanceof Set ? options.campaignIds : new Set(options.campaignIds || []);
  const adIds = options.adIds instanceof Set ? options.adIds : new Set(options.adIds || []);
  const keywordIds = options.keywordIds instanceof Set ? options.keywordIds : new Set(options.keywordIds || []);
  const COL = { date: 0, campaignId: 2, adgroupId: 3, keywordId: 4, adId: 5, convType: 12, convCount: 13, convAmount: 14 };
  const campaignMap = new Map();
  const creativeMap = new Map();
  const keywordMap = new Map();
  const unknownTypes = new Set();
  const engagementTypes = new Set();
  const typeDistribution = {};
  let rawRowCount = 0;

  const addToMap = (map, key, base, field, count, amount) => {
    const cur = map.get(key) || { ...base, dbCount: 0, purchases: 0, addToCart: 0, completeRegistration: 0, initiateCheckout: 0, revenue: 0, unconfirmed: 0 };
    cur[field] += count;
    if (field === 'purchases') cur.revenue += amount;
    map.set(key, cur);
  };

  const absorbRows = (dayRows) => {
    rawRowCount += dayRows.length;
    for (const r of dayRows) {
      const raw = String(r[COL.date] ?? '');
      if (raw.length !== 8) continue;
      const date = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
      if (date < since || date > until) continue;
      const campaignId = String(r[COL.campaignId] || '');
      const adgroupId = String(r[COL.adgroupId] || '');
      const keywordId = String(r[COL.keywordId] || '');
      const adId = String(r[COL.adId] || '');
      const convType = String(r[COL.convType] ?? '').trim();
      const count = Number(r[COL.convCount] || 0) || 0;
      const amount = Number(r[COL.convAmount] || 0) || 0;
      if (convType) typeDistribution[convType] = (typeDistribution[convType] || 0) + count;
      const { field, known, engagement } = classifyNaverConversionType(convType);
      if (!known && convType) unknownTypes.add(convType);
      if (engagement) { engagementTypes.add(convType); continue; }

      // 캠페인은 모든 기간의 정확한 합계를 보존해야 하므로 항상 집계하되, 현재 /stats에서
      // 실제로 존재하는 캠페인 ID만 남깁니다. 소재/키워드는 장기 백필 정책상 최근 일부만 수집하므로
      // 현재 target rows에 있는 ID만 집계해 리포트 전체 계정의 불필요한 세부 전환을 메모리에 두지 않습니다.
      if (!campaignIds.size || campaignIds.has(campaignId)) {
        addToMap(campaignMap, `${date}|${campaignId}`, { date, campaignId }, field, count, amount);
      }
      if (adId && adIds.has(adId)) {
        addToMap(creativeMap, `${date}|${adId}`, { date, campaignId, adgroupId, adId }, field, count, amount);
      }
      if (keywordId && keywordIds.has(keywordId)) {
        addToMap(keywordMap, `${date}|${keywordId}`, { date, campaignId, adgroupId, keywordId }, field, count, amount);
      }
    }
  };

  for (let i = 0; i < dayList.length; i++) {
    const day = dayList[i];
    assertMemorySafe(`전환 상세 리포트 ${day} 다운로드 전`);
    try {
      const created = await naverCreateStatReport(credentials, 'AD_CONVERSION_DETAIL', `${day}T00:00:00Z`);
      const reportJobId = created?.reportJobId || created?.id;
      if (!reportJobId) throw new Error(`보고서 생성 응답에 reportJobId가 없습니다: ${JSON.stringify(created)}`);
      const finished = await naverWaitForStatReport(credentials, reportJobId);
      if (!finished?.downloadUrl) throw new Error('보고서가 완료됐지만 다운로드 URL이 없습니다.');
      const dayRows = await naverDownloadStatReportRows(finished.downloadUrl, credentials);
      absorbRows(dayRows);
      const heapMb = process.memoryUsage().heapUsed / 1048576;
      console.log(`[naver-conversion-detail] ${day} 원본 ${dayRows.length}행 즉시 집계 · 캠페인 ${campaignMap.size} / 소재 ${creativeMap.size} / 키워드 ${keywordMap.size}건 · heapUsed=${heapMb.toFixed(0)}MB`);
      if (global.gc && (i % 3 === 2 || heapMb > 800)) global.gc();
    } catch (error) {
      if (error?.naverCode === 10004) {
        console.log(`[naver-conversion-detail] ${day} 리포트에 지표 없음(그날 전환 0건, 정상)`);
      } else {
        console.error(`[naver-conversion-detail] ${day} 리포트 실패 - 이 날짜는 /stats 값을 유지합니다:`, error?.message || error);
      }
    }
  }

  if (unknownTypes.size) console.log(`[naver-conversion-detail] ⚠️ 처음 보는 전환유형을 DB(리드)로 분류했습니다(확인 필요): ${JSON.stringify([...unknownTypes])}`);
  if (engagementTypes.size) console.log(`[naver-conversion-detail] 참여성 전환유형은 집계에서 제외했습니다: ${JSON.stringify([...engagementTypes])}`);
  console.log(`[naver-conversion-detail] 전환유형 값 분포(원본값→전환수): ${JSON.stringify(typeDistribution)}`);
  const result = {
    campaignRows: [...campaignMap.values()],
    creativeRows: [...creativeMap.values()],
    keywordRows: [...keywordMap.values()],
    rawRowCount,
  };
  console.log(`[naver-conversion-detail] ${since}~${until} 원본 ${rawRowCount}행 → 캠페인 ${result.campaignRows.length}, 소재 ${result.creativeRows.length}, 키워드 ${result.keywordRows.length}건으로 필요한 레벨만 집계`);
  return result;
}

async function naverFetchCampaignDailyMetrics(credentials, since, until) {
  const campaigns = await naverFetchCampaigns(credentials);
  const campaignIds = campaigns.map(c => c.nccCampaignId).filter(Boolean);
  if (!campaignIds.length) return [];
  const campaignNameMap = new Map(campaigns.map(c => [c.nccCampaignId, c.name]));
  const campaignTypeMap = new Map(campaigns.map(c => [c.nccCampaignId, naverCampaignTypeKo(c.campaignTp)]));
  const rowsOut = [];
  const typeDiag = new Map(); // 유형별로 /stats가 실제로 데이터를 돌려주는지 진단합니다.
  let completedCount = 0;
  await mapWithConcurrency(campaignIds, 6, async campaignId => {
    const rows = await naverStatsForIdsDaily(credentials, [campaignId], since, until);
    completedCount++;
    // (2026-08-31) 캠페인 630행(21개×30일) 처리만으로 힙이 140MB→2,767MB로 치솟는 사고가
    // 있었는데, 그때 로그엔 "구간 시작"과 "캠페인 수집 후" 딱 두 지점만 있어서 21개 캠페인 중
    // 정확히 어디서 튀는지 알 수 없었습니다. 이제 캠페인 3개마다 힙을 찍어서, 다음에 또
    // 발생하면 어느 캠페인(몇 번째 API 호출) 직후에 메모리가 급증하는지 바로 보이게 합니다.
    if (completedCount % 3 === 0 || completedCount === campaignIds.length) {
      const m = process.memoryUsage();
      console.log(`[메모리 세부] 캠페인 ${completedCount}/${campaignIds.length}개 처리 후 (campaignId=${campaignId}) - heapUsed=${(m.heapUsed / 1048576).toFixed(0)}MB rss=${(m.rss / 1048576).toFixed(0)}MB`);
    }
    const tp = campaignTypeMap.get(campaignId) || '(알수없음)';
    const cur = typeDiag.get(tp) || { campaigns: 0, rowsWithData: 0, totalRows: 0 };
    cur.campaigns++; cur.totalRows += rows.length;
    if (rows.some(r => Number(r.salesAmt || 0) > 0 || Number(r.impCnt || 0) > 0)) cur.rowsWithData++;
    typeDiag.set(tp, cur);
    for (const row of rows) {
      const conversions = splitNaverConversions(row);
      rowsOut.push({
        date: row.date,
        campaignId,
        campaignName: campaignNameMap.get(campaignId) || campaignId,
        campaignType: tp,
        impressions: Number(row.impCnt || 0),
        clicks: Number(row.clkCnt || 0),
        spend: Number(row.salesAmt || 0),
        dbCount: conversions.dbCount,
        purchases: conversions.purchases,
        revenue: conversions.revenue,
        addToCart: conversions.addToCart,
        completeRegistration: conversions.completeRegistration,
        initiateCheckout: conversions.initiateCheckout,
        unconfirmed: conversions.unconfirmed,
      });
    }
  });
  for (const [tp, v] of typeDiag) console.log(`[naver-campaign-stats] 유형=${tp} 캠페인${v.campaigns}개 중 실제 노출/비용 있는 캠페인 ${v.rowsWithData}개 (일별 행 ${v.totalRows}개 수집)`);
  return rowsOut;
}

function aggregateDailyFromDetailed(rows) {
  const byDate = new Map();
  for (const row of rows || []) {
    if (!row.date) continue;
    const cur = byDate.get(row.date) || { date: row.date, impressions: 0, clicks: 0, spend: 0, dbCount: 0, purchases: 0, revenue: 0, addToCart: 0, completeRegistration: 0, initiateCheckout: 0, unconfirmed: 0 };
    cur.impressions += Number(row.impressions || 0);
    cur.clicks += Number(row.clicks || 0);
    cur.spend += Number(row.spend || 0);
    cur.dbCount += Number(row.dbCount || 0);
    cur.purchases += Number(row.purchases || 0);
    cur.revenue += Number(row.revenue || 0);
    cur.addToCart += Number(row.addToCart || 0);
    cur.completeRegistration += Number(row.completeRegistration || 0);
    cur.initiateCheckout += Number(row.initiateCheckout || 0);
    cur.unconfirmed += Number(row.unconfirmed || 0);
    byDate.set(row.date, cur);
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

async function naverFetchDailyMetrics(credentials, since, until) {
  return aggregateDailyFromDetailed(await naverFetchCampaignDailyMetrics(credentials, since, until));
}

/* ========================================================================
   이미지 소재 제작 — 외부 AI 이미지 생성 API 연동
   -----------------------------------------------------------------------
   - 기본: CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN 이 있으면 Cloudflare Workers AI
     FLUX(무료, 하루 약 170장, 1:1만)로 만듭니다. 자세한 건 lib/imageAi.mjs.
   - Cloudflare 값이 없을 때만 IMAGE_AI_PROVIDER('openai' | 'custom')를 봅니다.
     openai(유료)는 IMAGE_AI_MODEL을 직접 적어야 씁니다(dall-e-3는 내려감).
   - custom은 IMAGE_AI_API_URL 로 { prompt, size, plan } 을 POST하고
     { images: [{ url }] } 형태의 JSON을 돌려주는 엔드포인트를 붙일 때 씁니다.
   - 아무것도 없으면 "무료 이미지 연결이 아직 설정되지 않았어요"를 보여 줍니다.
   ======================================================================== */
const IMAGE_AI_API_KEY = process.env.IMAGE_AI_API_KEY || '';
const IMAGE_AI_API_URL = process.env.IMAGE_AI_API_URL || '';
const IMAGE_AI_MODEL = process.env.IMAGE_AI_MODEL || '';

// ── 날씨 API (OpenWeatherMap) ────────────────────────────────────────────
const WEATHER_API_KEY = process.env.WEATHER_API_KEY || '';
function weatherApiConfigured() { return Boolean(WEATHER_API_KEY); }
// OpenWeatherMap의 condition id를 우리 규칙에서 쓰는 대분류로 단순화합니다.
// https://openweathermap.org/weather-conditions 참고
function classifyWeatherCondition(weatherId, tempC) {
  if (weatherId >= 200 && weatherId < 600) return 'rain'; // 뇌우~비
  if (weatherId >= 600 && weatherId < 700) return 'snow';
  if (tempC >= 28) return 'hot';
  if (tempC <= 5) return 'cold';
  if (weatherId === 800) return 'clear';
  return 'clouds';
}
async function fetchWeather(region) {
  if (!WEATHER_API_KEY) { const e = new Error('WEATHER_API_KEY가 설정되지 않았습니다.'); e.status = 400; throw e; }
  const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(region)},KR&appid=${WEATHER_API_KEY}&units=metric&lang=kr`;
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.message || '날씨 정보를 가져오지 못했습니다.'); e.status = res.status === 404 ? 404 : 502; throw e; }
  const tempC = data.main?.temp ?? null;
  const weatherId = data.weather?.[0]?.id ?? 800;
  return {
    region, tempC, description: data.weather?.[0]?.description || '', icon: data.weather?.[0]?.icon || '',
    humidity: data.main?.humidity ?? null, condition: classifyWeatherCondition(weatherId, tempC ?? 20),
  };
}
function matchWeatherRules(weather, rules, industry) {
  return rules.filter(r => {
    if (!r.enabled) return false;
    if (r.condition !== weather.condition) return false;
    if (r.industry && r.industry !== industry) return false;
    if (r.condition === 'hot' && r.temp_min != null && weather.tempC < Number(r.temp_min)) return false;
    if (r.condition === 'cold' && r.temp_max != null && weather.tempC > Number(r.temp_max)) return false;
    return true;
  });
}

function imageAiProvider() { return resolveImageProvider(process.env); }
function imageAiConfigured() { return Boolean(imageAiProvider()); }

function imageAiStatus() {
  const provider = imageAiProvider();
  // squareOnly: 무료 FLUX는 1:1만 만들어요(화면에서 비율 안내용).
  return { configured: Boolean(provider), provider, squareOnly: provider === 'cloudflare' };
}

/** 이미지 기획(표현방식·피사체·배경·문구·비율)을 하나의 생성 프롬프트 문장으로 정리합니다. */
function buildImageAiPrompt(plan) {
  const parts = [
    plan.visualType && `${plan.visualType} 스타일`,
    plan.subject && `메인 피사체: ${plan.subject}`,
    plan.background && `배경: ${plan.background}`,
    plan.mainText && `이미지 안에 강조할 메인 문구(참고용, 실제 텍스트 렌더링은 부정확할 수 있음): "${plan.mainText}"`,
  ].filter(Boolean);
  const base = parts.join(', ') || '광고용 제품 이미지';
  return plan.extraPrompt ? `${base}. 추가 요청: ${plan.extraPrompt}` : base;
}

const IMAGE_SIZE_BY_RATIO = { '1:1': '1024x1024', '9:16': '1024x1792', '16:9': '1792x1024' };

async function callExternalImageAi(plan) {
  const prompt = buildImageAiPrompt(plan);
  const size = IMAGE_SIZE_BY_RATIO[plan.ratio] || '1024x1024';
  const provider = imageAiProvider();

  if (provider === 'cloudflare') {
    return generateCloudflareImage(plan, cloudflareImageConfig(process.env));
  }

  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${IMAGE_AI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: IMAGE_AI_MODEL, prompt, size, n: 1 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `OpenAI API HTTP ${res.status}`);
    const images = (data.data || []).map(d => ({ url: d.url || null, base64: d.b64_json || null, revisedPrompt: d.revised_prompt || prompt }));
    if (!images.length) throw new Error('AI가 이미지를 반환하지 않았습니다.');
    return { images, prompt };
  }

  if (provider === 'custom') {
    const res = await fetch(IMAGE_AI_API_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, size, plan }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `외부 이미지 AI API HTTP ${res.status}`);
    if (!Array.isArray(data.images) || !data.images.length) throw new Error('AI 응답 형식이 올바르지 않습니다. (images 필요)');
    return { images: data.images.map(img => ({ url: img.url || null, base64: img.base64 || null, revisedPrompt: img.revisedPrompt || prompt })), prompt };
  }

  throw new Error(IMAGE_NOT_CONNECTED_MESSAGE);
}

/* ========================================================================
   광고 문구 자동 생성 — 외부 AI 연동
   -----------------------------------------------------------------------
   - AD_COPY_AI_PROVIDER 가 설정되어 있지 않으면(기본값) 프론트의 템플릿/규칙
     기반 생성만 동작합니다(이건 서버 연결 없이도 이미 정상 작동합니다).
   - 'anthropic' | 'openai' | 'custom' 중 하나로 설정하면 실제 외부 AI가
     캠페인 정보를 바탕으로 서로 다른 각도의 문구 안을 생성합니다.
   ======================================================================== */
const AD_COPY_AI_PROVIDER = (process.env.AD_COPY_AI_PROVIDER || '').trim().toLowerCase();
const AD_COPY_AI_API_KEY = process.env.AD_COPY_AI_API_KEY || '';
const AD_COPY_AI_API_URL = process.env.AD_COPY_AI_API_URL || '';
const AD_COPY_AI_MODEL = process.env.AD_COPY_AI_MODEL || '';

function adCopyAiConfigured() {
  if (AD_COPY_AI_PROVIDER === 'anthropic' || AD_COPY_AI_PROVIDER === 'openai') return Boolean(AD_COPY_AI_API_KEY);
  if (AD_COPY_AI_PROVIDER === 'custom') return Boolean(AD_COPY_AI_API_URL);
  return false;
}
function adCopyAiStatus() {
  return { configured: adCopyAiConfigured(), provider: AD_COPY_AI_PROVIDER || null };
}

function buildAdCopyAiPrompts(brief) {
  const system = [
    '당신은 성과형 디지털 광고 카피라이터입니다. 아래 규칙을 반드시 지키세요.',
    '1) 사실이 아닌 효능·효과·수치를 지어내지 않는다.',
    '2) 근거 없는 최상급 표현(업계 1위, 100% 효과 등)을 쓰지 않는다.',
    '3) 각 안은 서로 다른 설득 각도(angle)를 가져야 한다.',
    '',
    '반드시 아래 JSON 형식으로만 응답하세요. 코드블록이나 설명 텍스트 없이 순수 JSON만 출력합니다.',
    '{"variants":[{"label":"A안","angle":"","headline":"","body":"","description":"","cta":""}]}',
  ].join('\n');
  const user = [
    `광고주: ${brief.advertiserName}`,
    `매체: ${brief.channel}`,
    `상품/서비스: ${brief.productName}`,
    `캠페인 목적: ${brief.objective}`,
    brief.targetAudience && `타겟: ${brief.targetAudience}`,
    brief.keyBenefit && `핵심 혜택: ${brief.keyBenefit}`,
    brief.hookType && `선호 후킹 유형: ${brief.hookType}`,
    brief.tone && `톤앤매너: ${brief.tone}`,
    `CTA: ${brief.cta || '더 알아보기'}`,
    `${Math.max(1, Math.min(5, brief.variantCount || 3))}개의 서로 다른 광고 문구 안을 만들어주세요.`,
  ].filter(Boolean).join('\n');
  return { system, user };
}

function parseAdCopyAiJson(text) {
  const cleaned = String(text ?? '').replace(/```json/gi, '').replace(/```/g, '').trim();
  let parsed;
  try { parsed = JSON.parse(cleaned); } catch { throw new Error('AI 응답을 JSON으로 해석할 수 없습니다.'); }
  if (!Array.isArray(parsed.variants) || !parsed.variants.length) throw new Error('AI 응답 형식이 올바르지 않습니다. (variants 필요)');
  return parsed.variants.slice(0, 5).map((v, i) => ({
    variantId: makeId('copy'),
    label: cleanText(String(v?.label || `${String.fromCharCode(65 + i)}안`), 20),
    angle: cleanText(String(v?.angle || ''), 40),
    headline: cleanText(String(v?.headline || ''), 200),
    body: cleanText(String(v?.body || ''), 500),
    description: cleanText(String(v?.description || ''), 200),
    cta: cleanText(String(v?.cta || ''), 40),
  }));
}

async function callExternalAdCopyAi(brief, ctx = null) {
  const { system, user } = buildAdCopyAiPrompts(brief);
  const adCtx = ctx ? { ...ctx, feature: 'ad-copy' } : { feature: 'ad-copy' };

  // 광고주 키가 연결된 광고주면 그 키로 만듭니다(실패해도 회사 키로 대신 부르지 않음).
  if (adCtx.key) return parseAdCopyAiJson(await callWithAdvertiserKey(adCtx, system, user, { maxTokens: 1500 }));

  if (AD_COPY_AI_PROVIDER === 'anthropic' || AD_COPY_AI_PROVIDER === 'openai') {
    const provider = AD_COPY_AI_PROVIDER;
    const model = AD_COPY_AI_MODEL || (provider === 'openai' ? 'gpt-4o-mini' : 'claude-sonnet-4-6');
    let r;
    try {
      r = provider === 'openai'
        ? await openaiChat({ apiKey: AD_COPY_AI_API_KEY, model, system, user, temperature: 0.8, maxTokens: 1500 })
        : await anthropicMessage({ apiKey: AD_COPY_AI_API_KEY, model, system, user, maxTokens: 1500 });
    } catch (err) {
      void recordAiCall(adCtx, { provider, keySource: 'company', model, ok: false, error: err?.message });
      throw err;
    }
    void recordAiCall(adCtx, { provider, keySource: 'company', model: r.model, usage: r.usage, ok: true });
    return parseAdCopyAiJson(r.text);
  }

  if (AD_COPY_AI_PROVIDER === 'custom') {
    const res = await fetch(AD_COPY_AI_API_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemPrompt: system, userPrompt: user, brief }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `외부 AI API HTTP ${res.status}`);
    if (Array.isArray(data.variants)) return parseAdCopyAiJson(JSON.stringify(data));
    throw new Error('AI 응답 형식이 올바르지 않습니다. (variants 필요)');
  }

  throw new Error('AD_COPY_AI_PROVIDER가 설정되지 않았습니다.');
}

function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function base64urlDecode(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(input.length + ((4 - (input.length % 4)) % 4), '=');
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signToken(payload) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(payload));
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${header}.${body}.${signature}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  let payload;
  try { payload = JSON.parse(base64urlDecode(body)); } catch { return null; }
  if (typeof payload.exp === 'number' && Date.now() / 1000 > payload.exp) return null;
  // 미사용 자동 로그아웃: 정책보다 오래 유효한 토큰(예전 7일짜리 포함)은 받지 않습니다.
  if (!tokenLifetimeAllowed(payload, SESSION_IDLE_SECONDS)) return null;
  return payload;
}

function timingSafeStringEqual(a, b) {
  const aBuf = Buffer.from(String(a));
  const bBuf = Buffer.from(String(b));
  if (aBuf.length !== bBuf.length) {
    // 길이가 다르면 항상 false지만, 타이밍 공격 방지를 위해 같은 길이의 더미 비교를 한 번 수행합니다.
    crypto.timingSafeEqual(aBuf, aBuf);
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1] : null;
}

const ADMIN_USER = {
  id: 1,
  email: ADMIN_EMAIL,
  name: process.env.HOWTOM_ADMIN_NAME || '관리자',
  nickname: process.env.HOWTOM_ADMIN_NICKNAME || '',
  title: (process.env.HOWTOM_ADMIN_TITLE || '').trim(), // 직책(표시용, 권한과 무관)
  role: 'admin',
  advertiser_id: null,
  isOwner: true,
};

const ALL_INTERNAL_PERMISSIONS = ['dashboard.view','ads.view','campaign.view','campaign.edit','insights.view','insights.ai.use','reports.view','reports.proposal','reports.generate','reports.approve','content.create','content.approve','content.blog','assets.view','assets.upload','automation.view','automation.manage','advertisers.view','advertisers.manage','settings.manage','admin.users.manage','admin.roles.manage','admin.plans.manage','admin.system.manage'];
const MARKETER_PERMISSIONS = ['dashboard.view','ads.view','campaign.view','campaign.edit','insights.view','insights.ai.use','reports.view','reports.proposal','reports.generate','content.create','content.blog','assets.view','assets.upload','automation.view','advertisers.view'];
const DESIGNER_PERMISSIONS = ['dashboard.view','insights.view','content.create','assets.view','assets.upload','advertisers.view'];
const DEFAULT_ROLE_SEED = [
  { name: '관리자', description: 'HOWTOM 전체 설정과 관리 기능을 사용할 수 있습니다.', scope: 'internal', permission_keys: ALL_INTERNAL_PERMISSIONS, is_system: true },
  { name: '마케터', description: '광고 운영·분석·보고서·콘텐츠 실무 권한입니다.', scope: 'internal', permission_keys: MARKETER_PERMISSIONS, is_system: true },
  { name: '디자이너', description: '콘텐츠·자산·소재 인사이트 중심 권한입니다.', scope: 'internal', permission_keys: DESIGNER_PERMISSIONS, is_system: true },
];

// ── 웹 푸시 알림 ──
let vapidKeysCache = null;
async function getVapidKeys() {
  if (vapidKeysCache) return vapidKeysCache;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    vapidKeysCache = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    return vapidKeysCache;
  }
  // 환경변수가 없으면 처음 쓸 때 한 쌍을 만들어 DB에 둡니다(서버를 다시 켜도 같은 키라 구독이 유지돼요).
  const read = async () => (await pgPool.query('SELECT public_key, private_key FROM push_vapid_keys WHERE id = 1')).rows[0];
  let row = await read();
  if (!row) {
    const k = generateVapidKeys();
    const stored = ENCRYPTION_KEY ? `enc:${encryptSecret(k.privateKey)}` : k.privateKey;
    await pgPool.query('INSERT INTO push_vapid_keys (id, public_key, private_key) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING', [k.publicKey, stored]);
    row = await read();
  }
  const privateKey = row.private_key.startsWith('enc:') ? decryptSecret(row.private_key.slice(4)) : row.private_key;
  if (!privateKey) throw new Error('알림 키를 풀 수 없어요(SECRET_ENCRYPTION_KEY 확인).');
  vapidKeysCache = { publicKey: row.public_key, privateKey };
  return vapidKeysCache;
}
/** 이 권한을 가진 사람(역할 기준) + 최고관리자 */
/** 회사 직원 목록(연차·가져오기에서 이름 맞추기용): [{ key, name }] */
async function loadHrStaff(tenantId) {
  const r = await pgPool.query(
    `SELECT u.id::text AS id, u.name, u.title, u.is_owner, u.status FROM app_users u JOIN app_memberships m ON m.user_id = u.id AND m.tenant_id = u.tenant_id
      WHERE u.tenant_id = $1 AND NOT u.is_advertiser_account AND u.status IN ('active','invited','disabled')`, [tenantId]);
  const staff = r.rows.map(x => ({ key: x.is_owner ? 'owner' : x.id, name: x.name, title: x.title || '', active: x.status !== 'disabled' }));
  if (ADMIN_USER.name && !staff.some(x => x.key === 'owner')) staff.push({ key: 'owner', name: ADMIN_USER.name, title: ADMIN_USER.title, active: true });
  return staff;
}
/** 연차 화면에서 숨긴 사람 [{ personKey, userName }] */
async function loadHiddenLeavePeople(tenantId) {
  const r = await pgPool.query('SELECT person_key, user_name FROM leave_hidden_people WHERE tenant_id = $1 AND hidden ORDER BY user_name', [tenantId]);
  return r.rows.map(x => ({ personKey: x.person_key, userName: x.user_name }));
}
async function userKeysWithPermission(tenantId, permission) {
  const r = await pgPool.query(
    `SELECT DISTINCT m.user_id::text AS key FROM app_memberships m JOIN app_users u ON u.id = m.user_id
       JOIN app_roles r ON r.id = ANY(m.role_ids) AND r.tenant_id = m.tenant_id
      WHERE m.tenant_id = $1 AND $2 = ANY(r.permission_keys) AND u.status = 'active' AND m.advertiser_ids IS NULL AND NOT u.is_advertiser_account`,
    [tenantId, permission]);
  return ['owner', ...r.rows.map(x => x.key)];
}
/** 이 광고주의 포털 계정(사용 중) 사용자 키 */
async function advertiserAccountKeys(tenantId, advertiserId) {
  const r = await pgPool.query(
    `SELECT u.id::text AS key FROM app_users u JOIN app_memberships m ON m.user_id = u.id AND m.tenant_id = u.tenant_id
      WHERE u.tenant_id = $1 AND u.is_advertiser_account AND u.status = 'active' AND m.advertiser_ids IS NOT NULL AND $2 = ANY(m.advertiser_ids::text[])`,
    [tenantId, advertiserId]);
  return r.rows.map(x => x.key);
}
/** 사람들에게 알림 보내기(구독한 브라우저마다). 실패해도 요청 처리는 막지 않아요. */
async function notifyUsers(tenantId, userKeys, message, exceptKey = '') {
  try {
    const keys = [...new Set(userKeys.filter(k => k && k !== exceptKey))];
    if (!keys.length) return 0;
    const subs = await pgPool.query('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE tenant_id = $1 AND user_key = ANY($2::text[])', [tenantId, keys]);
    if (!subs.rows.length) return 0;
    const vapid = await getVapidKeys();
    const payload = pushPayload(message);
    let sent = 0;
    await Promise.all(subs.rows.map(async sub => {
      const r = await sendPush(vapid, sub, payload);
      if (r.ok) { sent += 1; await pgPool.query('UPDATE push_subscriptions SET last_sent_at = now() WHERE id = $1', [sub.id]); }
      else if (r.gone) await pgPool.query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
      else console.warn('[알림] 보내기 실패:', r.error);
    }));
    return sent;
  } catch (err) {
    console.warn('[알림] 보내기 실패:', err?.message || err);
    return 0;
  }
}

// ── 근태관리: 출근(사무실 IP에서 그날 처음 쓴 시각)·마지막 사용 기록 ──
const attendanceTouched = new Map();
const officeIpCache = new Map();
async function loadOfficeIps(tenantId, fresh = false) {
  const hit = officeIpCache.get(String(tenantId));
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.ips;
  const r = await pgPool.query('SELECT office_ips FROM hr_settings WHERE tenant_id = $1', [tenantId]);
  const ips = r.rows[0]?.office_ips || [];
  officeIpCache.set(String(tenantId), { at: Date.now(), ips });
  return ips;
}
async function touchAttendance(req, user, force = false) {
  const key = userKeyOf(user);
  if (!key) return;
  const now = Date.now();
  const last = attendanceTouched.get(key) || 0;
  if (!force && now - last < 60_000) return;
  attendanceTouched.set(key, now);
  const tenantId = await getCurrentTenantId();
  const ip = plainIp(clientIpFromRequest(req)) || '';
  const office = ipInOffice(ip, await loadOfficeIps(tenantId));
  await pgPool.query(
    `INSERT INTO attendance_days (tenant_id, user_key, user_name, work_date, first_seen_at, first_seen_ip, check_in_at, check_in_ip, last_seen_at, last_seen_ip)
       VALUES ($1,$2,$3,$4::date, now(), $5, CASE WHEN $6 THEN now() END, CASE WHEN $6 THEN $5 END, now(), $5)
     ON CONFLICT (tenant_id, user_key, work_date) DO UPDATE SET
       user_name = EXCLUDED.user_name, last_seen_at = now(), last_seen_ip = EXCLUDED.last_seen_ip,
       check_in_ip = CASE WHEN attendance_days.check_in_at IS NULL AND EXCLUDED.check_in_at IS NOT NULL THEN EXCLUDED.check_in_ip ELSE attendance_days.check_in_ip END,
       check_in_at = COALESCE(attendance_days.check_in_at, EXCLUDED.check_in_at)`,
    [tenantId, key, user.name || user.email || '이름 없음', hrKstDate(), ip || null, office]);
}

async function ensureDefaultRoles(tenantId) {
  const existing = await pgPool.query('SELECT count(*) FROM app_roles WHERE tenant_id = $1', [tenantId]);
  if (Number(existing.rows[0].count) === 0) {
    for (const role of DEFAULT_ROLE_SEED) {
      await pgPool.query(
        'INSERT INTO app_roles (tenant_id, name, description, scope, permission_keys, is_system) VALUES ($1,$2,$3,$4,$5,$6)',
        [tenantId, role.name, role.description, role.scope, role.permission_keys, role.is_system]
      );
    }
  }
  await ensureSettlementRole(tenantId);
}

// 업무 > 정산(지급액·수수료율·영업수당)은 대표(최고관리자)와 이 역할을 함께 받은 사람만 봅니다.
// 팀원 관리에서 사람에게 '정산 담당' 역할을 더 눌러 주면 됩니다. '관리자' 역할에도 들어 있지 않아요.
const systemRoleReady = new Set();
const SYSTEM_EXTRA_ROLES = [
  { key: 'settlement.manage', name: '정산 담당', description: '업무 > 정산(매출보고·수수료정산·영업수당·세금계산서 목록, 수수료율)을 보고 고칠 수 있습니다. 기존 역할에 더해서 배정하세요.' },
  { key: 'hr.manage', name: '인사 담당', description: '업무 > 지출요청 완료·반려, 근태관리의 연차 승인·반려와 모든 직원 출퇴근 기록, 사무실 IP 설정을 할 수 있습니다. 기존 역할에 더해서 배정하세요.' },
];
async function ensureSettlementRole(tenantId) {
  for (const role of SYSTEM_EXTRA_ROLES) await ensureSystemRole(tenantId, role);
}
// 팀원 관리 화면은 사용자 목록과 역할 목록을 동시에 불러와서, 잠금 없이 만들면 같은 역할이 두 번 생깁니다(2026-12-21에 실제로 생김).
// 회사마다 잠금을 걸고 만들고, 이미 두 개 이상이면 가장 먼저 만든 하나로 합칩니다(배정은 그대로 옮김).
async function ensureSystemRole(tenantId, { key, name, description }) {
  const readyKey = `${tenantId}:${key}`;
  if (systemRoleReady.has(readyKey)) return;
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`system-role:${key}:${tenantId}`]);
    const roles = await client.query(
      `SELECT id FROM app_roles WHERE tenant_id = $1 AND is_system AND name = $3 AND $2 = ANY(permission_keys) ORDER BY created_at, id`,
      [tenantId, key, name]);
    if (!roles.rows.length) {
      const other = await client.query(`SELECT 1 FROM app_roles WHERE tenant_id = $1 AND $2 = ANY(permission_keys)`, [tenantId, key]);
      if (!other.rows.length) {
        await client.query(
          `INSERT INTO app_roles (tenant_id, name, description, scope, permission_keys, is_system) VALUES ($1,$2,$3,'internal',$4,true)`,
          [tenantId, name, description, [key]]);
      }
    } else if (roles.rows.length > 1) {
      const keep = roles.rows[0].id;
      for (const { id } of roles.rows.slice(1)) {
        await client.query(
          `UPDATE app_memberships SET role_ids = ARRAY(SELECT DISTINCT r FROM unnest(array_replace(role_ids, $2::uuid, $3::uuid)) AS r)
            WHERE tenant_id = $1 AND $2::uuid = ANY(role_ids)`, [tenantId, id, keep]);
        await client.query('DELETE FROM app_roles WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
      }
      console.log(`[역할] '${name}' 역할 ${roles.rows.length}개를 하나로 합쳤어요(tenant ${tenantId}).`);
    }
    await client.query('COMMIT');
    systemRoleReady.add(readyKey);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(`[역할] ${name} 역할 확인 실패:`, err?.message || err);
  } finally {
    client.release();
  }
}

// 이미 기본 역할이 세팅된(오래된) 테넌트는 ensureDefaultRoles가 통째로 건너뛰므로,
// "광고주" 역할만 따로 보장합니다 - 광고주 계정을 처음 만들 때 자동으로 생성됩니다.
// 광고주는 최소 권한(대시보드 열람)만 갖고, 등급별 세부 기능은 각 API가 구독 등급을
// 직접 확인해서 별도로 제한합니다(역할 권한만으로는 등급을 표현할 수 없기 때문).
async function ensureAdvertiserRole(tenantId) {
  const existing = await pgPool.query(`SELECT id FROM app_roles WHERE tenant_id = $1 AND name = '광고주'`, [tenantId]);
  if (existing.rows.length) return existing.rows[0].id;
  const insert = await pgPool.query(
    `INSERT INTO app_roles (tenant_id, name, description, scope, permission_keys, is_system) VALUES ($1,'광고주','광고주 본인 계정입니다. 본인 광고주 데이터만 열람할 수 있습니다.','advertiser',$2,true) RETURNING id`,
    [tenantId, ['dashboard.view']]
  );
  return insert.rows[0].id;
}

/**
 * 같은 이메일로 거절된 가입 신청(로그인한 적 없는 행)이 남아 있으면 지웁니다.
 * 거절한 뒤에 그 이메일로 광고주 계정·광고주 초대·팀원 초대를 다시 할 수 있게 하려는 것입니다.
 * @returns {Promise<boolean>} 지웠으면 true
 */
async function freeRejectedSignup(tenantId, email) {
  if (!pgPool || !email) return false;
  const found = await pgPool.query('SELECT id, status, is_advertiser_account, is_owner FROM app_users WHERE tenant_id=$1 AND lower(email)=lower($2)', [tenantId, email]);
  const row = found.rows[0];
  if (!isReusableRejectedSignup(row)) return false;
  await pgPool.query(`DELETE FROM app_users WHERE id=$1 AND tenant_id=$2 AND status='rejected' AND is_advertiser_account=false AND is_owner=false`, [row.id, tenantId]);
  return true;
}

function hashUserPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyUserPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const parts = stored.split(':'); const salt = parts[0]; const hash = parts[1];
  const check = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(hash); const b = Buffer.from(check);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function resolveRequestUser(req) {
  const payload = verifyToken(bearerToken(req));
  return payload ? resolveUserFromClaims(payload) : null;
}
/** 이미 확인된 로그인 정보({ sub, email, iat })로 지금의 계정 상태·역할·담당 광고주를 읽습니다. Claude 연결도 같은 기준을 씁니다. */
async function resolveUserFromClaims(payload) {
  if (payload.sub === ADMIN_USER.id && payload.email === ADMIN_USER.email) {
    return { id: 'owner', email: ADMIN_USER.email, name: ADMIN_USER.name, isOwner: true, permissionKeys: ALL_INTERNAL_PERMISSIONS, advertiserIds: null, status: 'active', isAdvertiserAccount: false, tier: null };
  }
  if (!pgPool || typeof payload.sub !== 'string') return null;
  const result = await pgPool.query(
    'SELECT u.id, u.email, u.name, u.status, u.is_advertiser_account, u.session_revoked_at, m.id AS membership_id, m.role_ids, m.advertiser_ids FROM app_users u LEFT JOIN app_memberships m ON m.user_id = u.id WHERE u.id = $1',
    [payload.sub]
  );
  const row = result.rows[0];
  if (!row || row.status !== 'active') return null;
  // 관리자가 사용 중지·비밀번호 변경·"로그아웃시키기"로 로그인을 끊은 시각 이전에 발급된 토큰은 거부합니다.
  if (sessionRevoked(payload, row.session_revoked_at)) return null;
  // 멤버십 레코드가 없는 활성 사용자는 접근 불허합니다.
  // LEFT JOIN 결과 membership_id가 null이면 광고주 범위 없이 전체 광고주 접근으로 오인되는
  // BOLA 취약점(advertiserIds=null → !user.advertiserIds=true → 전체 허용)을 방지합니다.
  if (!row.membership_id) return null;
  const roleIds = row.role_ids || [];
  let permissionKeys = [];
  if (roleIds.length) {
    const roles = await pgPool.query('SELECT permission_keys FROM app_roles WHERE id = ANY($1::uuid[])', [roleIds]);
    permissionKeys = [...new Set(roles.rows.flatMap(r => r.permission_keys || []))];
  }
  // 광고주 계정은 항상 광고주 1곳으로 범위가 고정되어 있으므로, 그 광고주의 현재
  // 구독 등급을 매 요청마다 다시 조회합니다(등급을 바꾸면 재로그인 없이 즉시 반영).
  let tier = null;
  if (row.is_advertiser_account && row.advertiser_ids && row.advertiser_ids.length === 1) {
    const sub = await pgPool.query('SELECT plan_name FROM advertiser_subscriptions WHERE advertiser_id = $1', [row.advertiser_ids[0]]);
    tier = portalTierFromPlanName(sub.rows[0]?.plan_name || '미설정');
  }
  // 광고주 계정은 범위가 비어 있어도(null) 전체 광고주로 넓어지지 않게 빈 범위로 바꿉니다.
  const advertiserIds = normalizeAdvertiserIds(row.is_advertiser_account, row.advertiser_ids);
  // 전체 광고주를 담당하는 회사 직원은 역할과 관계없이 광고주·설정 메뉴 권한을 갖습니다.
  permissionKeys = withStaffBasePermissions(permissionKeys, row.is_advertiser_account, advertiserIds);
  return { id: row.id, email: row.email, name: row.name, isOwner: false, permissionKeys, advertiserIds, status: row.status, isAdvertiserAccount: row.is_advertiser_account, tier };
}

function hasPermission(user, key) {
  return Boolean(user && (user.isOwner || (user.permissionKeys && user.permissionKeys.includes(key))));
}
// canAccessAdvertiser → lib/authHelpers.mjs 에서 import됩니다.

/**
 * 캠페인·세트 관리 화면에서 넘어온 광고주 ID로 접근 권한을 확인합니다.
 * 같은 광고계정(매체 계정 ID)이 광고주 두 곳에 연결돼 있으면(예: 같은 이름 광고주가 중복 등록),
 * 목록 화면은 다른 쪽 광고주 ID를 넘길 수 있습니다. 그때는 요청한 사람이 접근 가능한 광고주 중
 * 같은 매체 계정이 연결된 곳으로 바꿔서 처리합니다(같은 광고계정을 다룰 권한이 이미 있다는 뜻이므로 안전).
 * 접근 가능한 곳이 없으면 null.
 */
async function resolveCampaignAdvertiserId(requester, advertiserId, channel) {
  if (canAccessAdvertiser(requester, advertiserId)) return advertiserId;
  if (!pgPool || !advertiserId || !channel) return null;
  const tenantId = await getCurrentTenantId();
  const r = await pgPool.query(
    `SELECT DISTINCT m2.advertiser_id::text AS id
       FROM media_accounts m1
       JOIN media_accounts m2 ON m2.tenant_id = m1.tenant_id AND m2.channel = m1.channel AND m2.account_id = m1.account_id AND m2.status = 'connected'
      WHERE m1.tenant_id = $1 AND m1.advertiser_id::text = $2 AND m1.channel = $3 AND m1.account_id IS NOT NULL AND m1.account_id <> ''`,
    [tenantId, advertiserId, channel]
  ).catch(() => ({ rows: [] }));
  const alt = r.rows.map(x => x.id).find(id => id !== advertiserId && canAccessAdvertiser(requester, id));
  if (alt) console.warn(`[campaign-access] 광고주 ${advertiserId} 대신 같은 ${channel} 계정이 연결된 ${alt}로 처리합니다(요청자 ${requester?.id}).`);
  return alt || null;
}
const CAMPAIGN_ACCESS_DENIED = '이 광고주에 접근할 권한이 없습니다. 내 계정의 담당 광고주 범위(설정 > 회사·팀원·권한)를 확인하거나, 다른 탭에서 계정을 바꿨다면 새로고침해 주세요.';
/** 보고서 지표·매체 목록 저장값을 정리합니다. 이상한 값은 버리고 길이를 제한합니다. */
const REPORT_METRIC_VARS = ['leads', 'purchases', 'clicks', 'impressions', 'reach', 'spend', 'revenue', 'payments', 'refunds'];
function normalizeReportMetricCatalog(input) {
  const src = input && typeof input === 'object' ? input : {};
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const platforms = Array.from(new Set((Array.isArray(src.platforms) ? src.platforms : []).map(v => text(v, 40)).filter(Boolean))).slice(0, 100);
  const labelOverrides = {};
  if (src.labelOverrides && typeof src.labelOverrides === 'object') {
    for (const [k, v] of Object.entries(src.labelOverrides).slice(0, 200)) {
      const key = text(k, 60), val = text(v, 40);
      if (/^[a-zA-Z0-9_]+$/.test(key) && val) labelOverrides[key] = val;
    }
  }
  const customMetrics = (Array.isArray(src.customMetrics) ? src.customMetrics : []).slice(0, 100).map(m => {
    const formula = text(m?.formula, 200);
    const tokens = formula.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
    if (!/^[a-zA-Z0-9_+\-*/().\s]+$/.test(formula) || tokens.some(t => !REPORT_METRIC_VARS.includes(t))) return null;
    const name = text(m?.name, 40);
    if (!name) return null;
    return {
      id: text(m?.id, 60) || `custom-${Date.now()}`,
      name,
      formula,
      unit: text(m?.unit, 10),
      description: text(m?.description, 300),
      direction: ['up', 'down', 'neutral'].includes(m?.direction) ? m.direction : 'up',
      aggregationType: ['sum', 'ratio', 'average', 'last'].includes(m?.aggregationType) ? m.aggregationType : 'ratio',
    };
  }).filter(Boolean);
  return { platforms, labelOverrides, customMetrics };
}

function denyUnlessPermitted(res, user, key) {
  if (hasPermission(user, key)) return false;
  sendJson(res, 403, { error: '이 작업을 수행할 권한이 없습니다.' });
  return true;
}

/* ========================================================================
   네이버 파워링크 캠페인 만들기 (캠페인 관리 > 캠페인 만들기)
   -----------------------------------------------------------------------
   회사 직원만 씁니다(광고주 계정·광고주 한 곳만 보는 팀원 계정은 막습니다 - 자동화 유료 기준과 같은 판단).
   새로 만드는 것 중 가장 위 단계는 항상 OFF로 만듭니다(lib/naverCampaignCreate.mjs).
   ======================================================================== */
const NAVER_CREATE_STAFF_ONLY = '캠페인 만들기는 회사 직원 계정만 쓸 수 있어요.';
const naverCreateRunning = new Set(); // 광고주별 동시 실행 막기(두 번 눌러 두 번 만들어지는 것 방지)

/** 네이버 생성 요청: 처리되지 않은 게 확실한 요청 수 초과(429·11001)만 다시 보냅니다. 5xx·시간 초과는 다시 보내지 않습니다. */
async function naverCreateRequest(method, uri, params, credentials, body, attempt = 1) {
  try {
    return await naverApiRequestOnce(method, uri, params, credentials, body);
  } catch (error) {
    const limited = error.httpStatus === 429 || error.naverCode === 11001;
    if (limited && attempt < 4) {
      await new Promise(r => setTimeout(r, 1500 * attempt + Math.floor(Math.random() * 300)));
      return naverCreateRequest(method, uri, params, credentials, body, attempt + 1);
    }
    throw error;
  }
}

async function naverCreateAccess(requester, requestedAdvertiserId) {
  if (!requester) return { status: 401, error: '인증이 필요합니다.' };
  if (requester.isAdvertiserAccount || automationPlanScope(requester).gated) return { status: 403, error: NAVER_CREATE_STAFF_ONLY };
  if (!hasPermission(requester, 'campaign.edit')) return { status: 403, error: '이 작업을 수행할 권한이 없습니다.' };
  if (!pgPool) return { status: 503, error: 'DB가 연결되지 않았습니다.' };
  const advertiserId = requestedAdvertiserId ? await resolveCampaignAdvertiserId(requester, requestedAdvertiserId, 'naver') : null;
  if (!advertiserId) return { status: 403, error: CAMPAIGN_ACCESS_DENIED };
  const tenantId = await getCurrentTenantId();
  const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver');
  if (!account || account.status !== 'connected' || !account.api_key) return { status: 400, error: '이 광고주에 네이버 검색광고 계정이 연결되어 있지 않아요. 광고계정 연동에서 먼저 연결해 주세요.' };
  return { advertiserId, tenantId, credentials: { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key } };
}

const notDeleted = x => x && !x.delFlag && x.status !== 'DELETED';
async function naverCreateLoad(credentials, { campaignId = '', adgroupId = '' } = {}) {
  const [channelRows, campaignRows] = await Promise.all([
    naverApiRequest('GET', '/ncc/channels', { channelTp: 'SITE' }, credentials),
    naverApiRequest('GET', '/ncc/campaigns', {}, credentials),
  ]);
  const channels = (Array.isArray(channelRows) ? channelRows : []).filter(c => notDeleted(c) && (!c.channelTp || c.channelTp === 'SITE'))
    .map(c => ({ id: c.nccBusinessChannelId, name: c.name || c.channelKey || '', url: c.channelKey || '', inspect: c.pcInspectStatus || c.mobileInspectStatus || '' }));
  const campaigns = (Array.isArray(campaignRows) ? campaignRows : []).filter(c => notDeleted(c) && c.campaignTp === 'WEB_SITE')
    .map(c => ({ id: c.nccCampaignId, name: c.name || '', on: c.userLock !== true }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  let adgroups = [];
  if (campaignId && campaigns.some(c => c.id === campaignId)) {
    const rows = await naverApiRequest('GET', '/ncc/adgroups', { nccCampaignId: campaignId }, credentials);
    adgroups = (Array.isArray(rows) ? rows : []).filter(notDeleted)
      .map(g => ({ id: g.nccAdgroupId, name: g.name || '', on: g.userLock !== true, campaignId, bidAmt: Number(g.bidAmt || 0), channelId: g.pcChannelId || g.mobileChannelId || '' }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }
  let existingKeywords = [];
  if (adgroupId && adgroups.some(g => g.id === adgroupId)) {
    const rows = await naverApiRequest('GET', '/ncc/keywords', { nccAdgroupId: adgroupId }, credentials);
    existingKeywords = (Array.isArray(rows) ? rows : []).filter(notDeleted).map(k => k.keyword).filter(Boolean);
  }
  return { channels, campaigns, adgroups, existingKeywords };
}

function naverCreateInput(body) {
  const input = body && typeof body.input === 'object' && body.input ? body.input : {};
  const pick = (k, max = 20000) => (typeof input[k] === 'string' || typeof input[k] === 'number') ? String(input[k]).slice(0, max) : '';
  return {
    mode: pick('mode', 40), campaignName: pick('campaignName', 200), dailyBudget: pick('dailyBudget', 30), campaignId: pick('campaignId', 120),
    adgroupName: pick('adgroupName', 200), groupBid: pick('groupBid', 30), channelId: pick('channelId', 120), adgroupId: pick('adgroupId', 120),
    keywords: pick('keywords', 60000), adType: pick('adType', 10), landingUrl: pick('landingUrl', 1000),
    headline: pick('headline', 200), description: pick('description', 400), headlines: pick('headlines', 4000), descriptions: pick('descriptions', 4000),
  };
}

/* ========================================================================
   구독 상품 / 광고주별 구독 / 사용량 (구독 상품 서버 이전)
   -----------------------------------------------------------------------
   예전엔 이 전체 로직(canUseFeature 등)이 브라우저 localStorage 위에서만
   동작해서 개발자도구로 손쉽게 우회 가능했습니다. 아래는 그 로직을 그대로
   서버로 옮긴 것으로, 동작 방식(한도 계산 규칙)은 완전히 동일합니다.
   ======================================================================== */
function deriveEntitlementsFromPlan(entitlements) {
  const list = Array.isArray(entitlements) ? entitlements : [];
  const find = key => list.find(e => e.featureKey === key);
  const blog = find('content.blog'), videoScript = find('content.video-script'), document_ = find('content.document');
  const adCreation = find('content.ad-creation'), aiContent = find('ai.content'), blogIntegration = find('content.blog-integration');
  return {
    blogEnabled: blog ? blog.enabled : true,
    blogPostsPerMonth: blog?.limit ?? null,
    videoScriptsPerMonth: videoScript?.limit ?? null,
    documentsPerMonth: document_?.limit ?? null,
    adCreationsPerMonth: adCreation?.limit ?? null,
    aiCreditsPerMonth: aiContent?.limit ?? null,
    blogIntegrations: blogIntegration?.limit ?? null,
    // 자동화(AI 추천·조치·자동화 규칙) - 상품에 'automation'이 켜져 있을 때만(유료)
    automationEnabled: Boolean(find('automation')?.enabled),
    // 부정클릭차단(추가 상품) - 상품에 'clickguard'가 있을 때만 켭니다. 없는 상품을 적용해도 기존 값은 그대로 둡니다.
    ...(find(CLICK_GUARD_FEATURE_KEY)?.enabled ? { clickGuardEnabled: true } : {}),
  };
}
/**
 * 상품을 광고주 구독에 적용합니다. 상품이 정하는 기능 권한만 바꾸고, 광고주에게 보여줄 메뉴·메타 잠재고객처럼
 * 직원이 직접 켠 값은 유지합니다. activate면 상태를 '이용 중(active)'으로 바꿉니다(구독 신청 승인).
 */
async function applyPlanToAdvertiser(tenantId, advertiserId, plan, { activate = false } = {}) {
  const current = await ensureAdvertiserSubscription(tenantId, advertiserId);
  // 부정클릭차단처럼 기능 하나만 든 추가 상품은 기존 구독 상품(이름·다른 기능)을 바꾸지 않고 그 기능만 켭니다.
  if (isClickGuardOnlyPlan(plan.entitlements)) {
    const merged = { ...(current.entitlements || {}), clickGuardEnabled: true };
    const upd = await pgPool.query(
      `UPDATE advertiser_subscriptions SET entitlements=$3${activate ? ", status='active'" : ''}, updated_at=now() WHERE advertiser_id=$1 AND tenant_id=$2 RETURNING *`,
      [advertiserId, tenantId, JSON.stringify(merged)]
    );
    return upd.rows[0];
  }
  const entitlements = mergePlanEntitlements(current.entitlements, deriveEntitlementsFromPlan(plan.entitlements));
  const upd = await pgPool.query(
    `UPDATE advertiser_subscriptions SET plan_id=$3, plan_name=$4, entitlements=$5${activate ? ", status='active'" : ''}, updated_at=now() WHERE advertiser_id=$1 AND tenant_id=$2 RETURNING *`,
    [advertiserId, tenantId, plan.id, plan.name, JSON.stringify(entitlements)]
  );
  return upd.rows[0];
}
let subscriptionRequestsTableReady = false;
/** 서버 시작 때 스키마 적용이 잠금 경합으로 건너뛰어졌어도 신청 테이블은 있게 합니다. */
async function ensureSubscriptionRequestsTable() {
  if (subscriptionRequestsTableReady || !pgPool) return;
  await pgPool.query(`CREATE TABLE IF NOT EXISTS subscription_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES subscription_plans(id) ON DELETE SET NULL,
    plan_name TEXT NOT NULL, monthly_price NUMERIC, status TEXT NOT NULL DEFAULT 'pending', note TEXT,
    requested_by TEXT, requested_by_name TEXT, decided_by TEXT, decided_by_name TEXT, decision_note TEXT, decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pgPool.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_requests_pending ON subscription_requests(advertiser_id) WHERE status = 'pending'`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_subscription_requests_tenant ON subscription_requests(tenant_id, status, created_at DESC)`);
  subscriptionRequestsTableReady = true;
}
async function ensureAdvertiserSubscription(tenantId, advertiserId) {
  const existing = await pgPool.query('SELECT * FROM advertiser_subscriptions WHERE advertiser_id = $1', [advertiserId]);
  if (existing.rows.length) return existing.rows[0];
  const renewsAt = new Date(); renewsAt.setMonth(renewsAt.getMonth() + 1);
  const insert = await pgPool.query(
    `INSERT INTO advertiser_subscriptions (tenant_id, advertiser_id, plan_name, status, entitlements, renews_at, note)
     VALUES ($1,$2,'미설정','active',$3,$4,'구독 상품이 아직 지정되지 않았습니다.') RETURNING *`,
    [tenantId, advertiserId, JSON.stringify({ blogEnabled: true }), renewsAt.toISOString()]
  );
  return insert.rows[0];
}
function getFeatureLimit(sub, feature) {
  const e = sub.entitlements || {};
  if (feature === 'blog') return e.blogEnabled === false ? 0 : e.blogPostsPerMonth;
  if (feature === 'video-script') return e.videoScriptsPerMonth;
  if (feature === 'document') return e.documentsPerMonth;
  if (feature === 'ad-creation') return e.adCreationsPerMonth;
  if (feature === 'ai-generation') return e.aiCreditsPerMonth;
  return undefined;
}
async function getMonthlyUsage(advertiserId, feature, date = new Date()) {
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1).toISOString();
  const nextMonthStart = new Date(date.getFullYear(), date.getMonth() + 1, 1).toISOString();
  // pending(예약 중)도 카운트에 포함해야, 동시에 들어온 두 번째 요청이 "아직 안 끝났으니
  // 반영 안 됐다"고 착각해서 한도를 넘겨 승인하는 걸 막을 수 있습니다. failed는 제외합니다.
  const res = await pgPool.query(
    `SELECT COALESCE(SUM(quantity),0) as total FROM usage_events
     WHERE advertiser_id = $1 AND feature = $2 AND status IN ('confirmed','pending')
       AND created_at >= $3 AND created_at < $4`,
    [advertiserId, feature, monthStart, nextMonthStart]
  );
  return Number(res.rows[0].total) || 0;
}

/**
 * 원자적 사용량 예약. 아래 순서를 하나의 트랜잭션 + advisory lock으로 묶어서,
 * "잔여 1건에서 동시 요청 2건이 둘 다 통과"하는 경쟁 상태를 막습니다:
 *   1) 같은 sourceId(=idempotency key)로 이미 예약/확정된 게 있으면 그 기존 레코드를
 *      그대로 반환합니다(재시도 안전 - 사용량이 중복으로 깎이지 않습니다).
 *   2) 없으면 advisory lock으로 "이 광고주의 이 기능" 요청을 직렬화한 뒤, 지금까지의
 *      사용량(confirmed+pending)을 다시 계산해서 한도 안이면 status='pending'으로
 *      즉시 기록(예약)하고, 넘으면 예약하지 않고 거절합니다.
 * 외부 AI 호출은 이 함수가 반환한 뒤(잠금이 풀린 뒤)에 실행해야 합니다 - 오래 걸리는
 * 외부 호출 동안 DB 커넥션/락을 붙들고 있지 않기 위해서입니다.
 */
async function reserveUsage(tenantId, advertiserId, feature, action, sourceId, quantity = 1) {
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    if (sourceId) {
      const existing = await client.query(
        `SELECT * FROM usage_events WHERE advertiser_id=$1 AND feature=$2 AND action=$3 AND source_id=$4 LIMIT 1`,
        [advertiserId, feature, action, sourceId]
      );
      if (existing.rows.length) {
        const ev = existing.rows[0];
        if (ev.status === 'confirmed' || ev.status === 'pending') {
          // confirmed: 이미 완료된 시도. pending: 처리 중인 시도.
          // 양쪽 모두 replayed:true로 반환해 외부 AI 재호출을 막습니다.
          await client.query('COMMIT');
          return { reserved: true, replayed: true, event: ev, check: null };
        }
        // status === 'failed' → 확실히 실패한 시도.
        // 현재 구독·한도를 다시 확인하고 재예약합니다(즉시 승인하지 않습니다).
      }
    }
    // 같은 광고주+기능에 대한 동시 요청을 직렬화합니다(advisory lock은 트랜잭션 종료 시 자동 해제).
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`usage:${advertiserId}:${feature}`]);
    const subRes = await client.query('SELECT * FROM advertiser_subscriptions WHERE advertiser_id = $1', [advertiserId]);
    let sub = subRes.rows[0];
    if (!sub) {
      const renewsAt = new Date(); renewsAt.setMonth(renewsAt.getMonth() + 1);
      const insertSub = await client.query(
        `INSERT INTO advertiser_subscriptions (tenant_id, advertiser_id, plan_name, status, entitlements, renews_at, note)
         VALUES ($1,$2,'미설정','active',$3,$4,'구독 상품이 아직 지정되지 않았습니다.') RETURNING *`,
        [tenantId, advertiserId, JSON.stringify({ blogEnabled: true }), renewsAt.toISOString()]
      );
      sub = insertSub.rows[0];
    }
    const limit = getFeatureLimit(sub, feature);
    const statusOk = ['trial', 'active'].includes(sub.status);
    const enabled = feature !== 'blog' || sub.entitlements?.blogEnabled !== false;
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
    const usedRes = await client.query(
      `SELECT COALESCE(SUM(quantity),0) as total FROM usage_events
       WHERE advertiser_id=$1 AND feature=$2 AND status IN ('confirmed','pending') AND created_at >= $3 AND created_at < $4`,
      [advertiserId, feature, monthStart, nextMonthStart]
    );
    const used = Number(usedRes.rows[0].total) || 0;
    const check = {
      allowed: statusOk && enabled && (limit == null || used + quantity <= limit),
      subscription: sub, limit: limit ?? undefined, used, remaining: limit == null ? undefined : Math.max(0, limit - used),
      reason: !statusOk ? `구독 상태(${sub.status})로는 이용할 수 없습니다.` : !enabled ? '기능 사용 안 함' : (limit != null && used + quantity > limit) ? '이번 달 사용 한도 초과' : '',
    };
    if (!check.allowed) {
      await client.query('COMMIT'); // 아무것도 안 만들었으니 그냥 커밋(=advisory lock 해제)
      return { reserved: false, replayed: false, event: null, check };
    }
    // 같은 sourceId의 실패 기록이 있으면 UPDATE로 재활성화(INSERT 대신)합니다.
    let insertEvent;
    if (sourceId) {
      const failedRow = await client.query(
        `UPDATE usage_events SET status='pending', tenant_id=$1, subscription_id=$2, quantity=$3, created_at=now()
         WHERE advertiser_id=$4 AND feature=$5 AND action=$6 AND source_id=$7 AND status='failed' RETURNING *`,
        [tenantId, sub.id, quantity, advertiserId, feature, action, sourceId]
      );
      if (failedRow.rows.length) insertEvent = failedRow;
    }
    if (!insertEvent) {
      insertEvent = await client.query(
        `INSERT INTO usage_events (tenant_id, advertiser_id, subscription_id, feature, action, quantity, source_id, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'pending') RETURNING *`,
        [tenantId, advertiserId, sub.id, feature, action, quantity, sourceId || null]
      );
    }
    await client.query('COMMIT');
    return { reserved: true, replayed: false, event: insertEvent.rows[0], check };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
/** 외부 생성이 성공적으로 끝났을 때 - pending을 confirmed로 확정합니다(딱 한 번만). */
async function confirmUsageReservation(eventId) {
  if (!eventId) return;
  await pgPool.query(`UPDATE usage_events SET status='confirmed' WHERE id=$1 AND status='pending'`, [eventId]);
}
/** 외부 생성이 확실히 실패했을 때 - 예약을 반환합니다(한도 집계에서 제외). */
async function refundUsageReservation(eventId) {
  if (!eventId) return;
  await pgPool.query(`UPDATE usage_events SET status='failed' WHERE id=$1 AND status='pending'`, [eventId]);
}
async function canUseFeatureCheck(tenantId, advertiserId, feature) {
  const sub = await ensureAdvertiserSubscription(tenantId, advertiserId);
  const limit = getFeatureLimit(sub, feature);
  const used = await getMonthlyUsage(advertiserId, feature);
  const statusOk = ['trial', 'active'].includes(sub.status);
  const enabled = feature !== 'blog' || sub.entitlements?.blogEnabled !== false;
  const allowed = statusOk && enabled && (limit == null || used < limit);
  return {
    allowed, subscription: sub, limit: limit ?? undefined, used,
    remaining: limit == null ? undefined : Math.max(0, limit - used),
    reason: !statusOk ? '구독 상태 확인 필요' : !enabled ? '기능 사용 안 함' : (limit != null && used >= limit) ? '이번 달 사용 한도 초과' : '',
  };
}

// 구독 상품 이름으로 등급을 판정합니다. "구독 상품 관리"에서 만든 상품명과 정확히
// 일치해야 하므로, 상품명을 바꾸면 이 매핑도 같이 바꿔야 합니다.
// resolveRequestUser()가 광고주 계정(is_advertiser_account=true)의 등급을 매길 때 씁니다.
function portalTierFromPlanName(planName) {
  // 예전엔 "HOWTOM CONTENT PRO"와 완전히 똑같은 문자열이어야만 매칭됐습니다 - 실제로
  // "CONTENT PRO"(HOWTOM 접두어 없이)로 저장된 구독이 있어서 조용히 "미설정"으로
  // 떨어지는 사고가 있었습니다. 대소문자·공백·접두어 차이에 안전하도록 부분 일치로
  // 바꿉니다. 순서가 중요합니다 - "CONTENT PRO"를 "INSIGHT"보다 먼저 검사해야 합니다.
  const upper = (planName || '').toUpperCase();
  if (upper.includes('CONTENT PRO')) return 3;
  if (upper.includes('INSIGHT')) return 2;
  if (upper.includes('VIEW')) return 1;
  return 0; // 미설정 또는 인식 못 하는 상품명
}
const PORTAL_TIER_LABEL = { 0: '미설정', 1: 'VIEW', 2: 'INSIGHT', 3: 'CONTENT PRO' };

function inactiveAccountMessage(status) {
  const messages = { invited: '아직 초대를 수락하지 않은 계정입니다. 관리자에게 문의하세요.', pending: '가입 신청이 접수되어 관리자 승인을 기다리고 있습니다. 승인 후 이용하실 수 있습니다.', rejected: '가입 신청이 승인되지 않았습니다. 관리자에게 문의하세요.', disabled: '사용이 중지된 계정입니다.' };
  return messages[status] || '사용이 중지된 계정입니다.';
}

/** 본인 확인이 끝난 팀원·광고주 계정의 로그인 응답(비밀번호 로그인과 카카오 로그인이 같이 씁니다). */
async function issueMemberLogin(row, now) {
  await pgPool.query('UPDATE app_users SET last_login_at = now() WHERE id = $1', [row.id]);
  const token = signToken(sessionClaims({ sub: row.id, email: row.email }, now, SESSION_IDLE_SECONDS));
  const resolvedUser = await resolveRequestUser({ headers: { authorization: 'Bearer ' + token } });
  return { token, session: sessionInfo(SESSION_IDLE_SECONDS), user: { id: row.id, email: row.email, name: row.name, role: resolvedUser?.permissionKeys?.includes('admin.system.manage') ? 'admin' : 'member', advertiser_id: null, permissionKeys: resolvedUser?.permissionKeys || [], advertiserIds: resolvedUser?.advertiserIds ?? null, isOwner: false, isAdvertiserAccount: resolvedUser?.isAdvertiserAccount || false, tier: resolvedUser?.tier ?? null, tierLabel: resolvedUser?.tier != null ? PORTAL_TIER_LABEL[resolvedUser.tier] : null } };
}

/* ── 카카오 로그인 ─────────────────────────────────────────────────────
   이미 있는 계정에 카카오계정을 연결해 두고(로그인 화면 또는 설정 > 내 정보), 다음부터 카카오로 로그인합니다. 새 가입은 없습니다.
   앱 키(KAKAO_REST_API_KEY)는 카카오모먼트와 같이 쓰고, 클라이언트 시크릿은 로그인용(KAKAO_LOGIN_CLIENT_SECRET)을 따로 씁니다.
   Redirect URI 기본값: https://app.howtom.co.kr/api/auth/kakao/callback (KAKAO_LOGIN_REDIRECT_URI로 변경 가능) */
// 카카오디벨로퍼스의 클라이언트 시크릿은 '카카오 로그인'용과 '비즈니스 인증'용 코드가 서로 다릅니다.
// KAKAO_CLIENT_SECRET은 비즈니스 인증(카카오모먼트)용이고, 로그인용은 KAKAO_LOGIN_CLIENT_SECRET에 따로 넣습니다.
const KAKAO_LOGIN_CLIENT_SECRET = (process.env.KAKAO_LOGIN_CLIENT_SECRET || '').trim() || KAKAO_CLIENT_SECRET;
function kakaoLoginRedirectUri() {
  return process.env.KAKAO_LOGIN_REDIRECT_URI || `${(process.env.APP_PUBLIC_URL || 'https://app.howtom.co.kr').replace(/\/+$/, '')}${KAKAO_LOGIN_CALLBACK_PATH}`;
}
let kakaoLoginTableReady = null;
/** 서버 시작 때 schema.sql 적용이 건너뛰어졌어도 처음 쓸 때 만들어 둡니다. */
function ensureKakaoLoginTable() {
  kakaoLoginTableReady ??= pgPool.query(KAKAO_LOGIN_TABLE_SQL).catch(error => { kakaoLoginTableReady = null; throw error; });
  return kakaoLoginTableReady;
}
/** 관리자가 비밀번호를 새로 정해 주면(담당자 교체·계정 도용 등) 이전 사람의 카카오 로그인도 함께 끊습니다. */
async function removeKakaoLoginLink(tenantId, userKey) {
  await ensureKakaoLoginTable();
  const r = await pgPool.query('DELETE FROM app_user_kakao_logins WHERE tenant_id=$1 AND user_key=$2 RETURNING id', [tenantId, String(userKey)]);
  return r.rows.length > 0;
}
/**
 * 로그인 화면에서 바로 연결: 방금 카카오에서 본인 확인한 카카오계정(쿠키의 표)을, 비밀번호까지 확인된 계정에 연결합니다.
 * 이미 다른 카카오계정이 연결된 계정이면 바꾸지 않습니다(바꾸려면 설정 > 내 정보에서 해제). 실패해도 로그인은 그대로 됩니다.
 */
async function connectPendingKakao(req, userKey, email) {
  try {
    const pending = verifyKakaoLoginToken(readCookie(req.headers.cookie, KAKAO_LOGIN_PENDING_COOKIE), ['pending'], JWT_SECRET);
    if (!pending || !pgPool) return 'expired';
    const tenantId = await getCurrentTenantId();
    await ensureKakaoLoginTable();
    const inserted = await pgPool.query(
      `INSERT INTO app_user_kakao_logins (tenant_id, user_key, user_id, kakao_user_id, last_login_at) VALUES ($1,$2,$3,$4,now())
       ON CONFLICT DO NOTHING RETURNING id`,
      [tenantId, userKey, userKey === 'owner' ? null : userKey, pending.kakaoUserId]);
    if (!inserted.rows.length) {
      const same = await pgPool.query('SELECT 1 FROM app_user_kakao_logins WHERE tenant_id=$1 AND user_key=$2 AND kakao_user_id=$3', [tenantId, userKey, pending.kakaoUserId]);
      return same.rows.length ? 'linked' : 'already_linked';
    }
    addLog({ action: 'kakao_login_linked', email, actorId: userKey, ip: getClientIp(req), result: 'success' });
    return 'linked';
  } catch (error) {
    console.error('[카카오 로그인] 로그인 화면 연결 실패:', error?.message || error);
    return 'failed';
  }
}
/** 인증 코드를 카카오 회원번호로 바꿉니다. 받은 카카오 토큰은 저장하지 않고 버립니다. */
async function fetchKakaoLoginUserId(code) {
  const tokenRes = await fetch(`${KAKAO_AUTH_BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: kakaoTokenRequestBody({ clientId: KAKAO_REST_API_KEY, clientSecret: KAKAO_LOGIN_CLIENT_SECRET, redirectUri: kakaoLoginRedirectUri(), code }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !token.access_token) throw new Error(`토큰 발급 실패 ${tokenRes.status} ${token.error_code || token.error || ''}`);
  const infoRes = await fetch(`${KAKAO_API_BASE}/v1/user/access_token_info`, { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(15_000) });
  const info = await infoRes.json().catch(() => ({}));
  if (!infoRes.ok || !info.id) throw new Error(`회원번호 조회 실패 ${infoRes.status} ${info.code || ''}`);
  return String(info.id);
}

async function handleKakaoLogin(req, res, pathname) {
  const enabled = Boolean(KAKAO_REST_API_KEY && JWT_SECRET && ADMIN_EMAIL && ADMIN_PASSWORD && pgPool);
  const secure = kakaoLoginRedirectUri().startsWith('https:');
  const ip = getClientIp(req);

  if (req.method === 'GET' && pathname === '/api/auth/kakao/config') { sendJson(res, 200, { enabled }); return true; }

  // 카카오가 브라우저를 돌려보내는 주소입니다. 화면에는 오류 문장 대신 정해진 코드만 넘깁니다.
  if (req.method === 'GET' && pathname === KAKAO_LOGIN_CALLBACK_PATH) {
    const q = new URL(req.url, 'http://x').searchParams;
    const state = verifyKakaoLoginToken(q.get('state') || '', ['login', 'link'], JWT_SECRET);
    const linking = state?.purpose === 'link';
    const back = (code, ticket, pending) => {
      const cookies = [kakaoLoginCookie(KAKAO_LOGIN_STATE_COOKIE, '', 0, secure)];
      if (ticket) cookies.push(kakaoLoginCookie(KAKAO_LOGIN_TICKET_COOKIE, ticket, KAKAO_LOGIN_TICKET_SECONDS, secure));
      if (pending) cookies.push(kakaoLoginCookie(KAKAO_LOGIN_PENDING_COOKIE, pending, KAKAO_LOGIN_PENDING_SECONDS, secure));
      res.writeHead(302, { ...SECURITY_HEADERS, 'Referrer-Policy': 'no-referrer', Location: `${linking ? '/settings/control/account' : '/'}?kakao_login=${code}`, 'Cache-Control': 'no-store', 'Set-Cookie': cookies });
      res.end();
      return true;
    };
    if (!enabled) return back('unavailable');
    if (!state || !stateMatchesBrowser(state, readCookie(req.headers.cookie, KAKAO_LOGIN_STATE_COOKIE))) return back('expired');
    if (q.get('error')) return back(q.get('error') === 'access_denied' ? 'cancelled' : 'failed');
    if (!q.get('code')) return back('failed');
    try {
      const kakaoUserId = await fetchKakaoLoginUserId(q.get('code'));
      const tenantId = await getCurrentTenantId();
      await ensureKakaoLoginTable();
      if (linking) {
        const isOwner = state.userKey === 'owner';
        let email = ADMIN_USER.email;
        if (!isOwner) {
          const row = (await pgPool.query('SELECT email, status, session_revoked_at FROM app_users WHERE id=$1 AND tenant_id=$2', [state.userKey, tenantId])).rows[0];
          if (!row || row.status !== 'active' || sessionRevoked(state, row.session_revoked_at)) return back('expired');
          email = row.email;
        }
        try {
          await pgPool.query(
            `INSERT INTO app_user_kakao_logins (tenant_id, user_key, user_id, kakao_user_id) VALUES ($1,$2,$3,$4)
             ON CONFLICT (tenant_id, user_key) DO UPDATE SET kakao_user_id=EXCLUDED.kakao_user_id, linked_at=now(), last_login_at=NULL`,
            [tenantId, state.userKey, isOwner ? null : state.userKey, kakaoUserId]);
        } catch (error) {
          if (error?.code === '23505') return back('in_use');
          throw error;
        }
        addLog({ action: 'kakao_login_linked', email, actorId: state.userKey, ip, result: 'success' });
        return back('linked');
      }
      const link = (await pgPool.query('SELECT user_key FROM app_user_kakao_logins WHERE tenant_id=$1 AND kakao_user_id=$2', [tenantId, kakaoUserId])).rows[0];
      if (!link) return back('not_linked', null, signKakaoLoginToken('pending', { kakaoUserId }, JWT_SECRET, KAKAO_LOGIN_PENDING_SECONDS));
      return back('ok', signKakaoLoginToken('ticket', { userKey: link.user_key, kakaoUserId }, JWT_SECRET, KAKAO_LOGIN_TICKET_SECONDS));
    } catch (error) {
      console.error('[카카오 로그인] 콜백 처리 실패:', error?.message || error);
      return back('failed');
    }
  }

  if (!enabled) { sendJson(res, 400, { error: '카카오 로그인이 아직 설정되지 않았습니다.' }); return true; }
  const tenantId = await getCurrentTenantId();
  const start = (purpose, payload) => {
    const nonce = crypto.randomBytes(24).toString('base64url');
    const state = signKakaoLoginToken(purpose, { ...payload, nonce }, JWT_SECRET, KAKAO_LOGIN_STATE_SECONDS);
    res.setHeader('Set-Cookie', kakaoLoginCookie(KAKAO_LOGIN_STATE_COOKIE, nonce, KAKAO_LOGIN_STATE_SECONDS, secure));
    sendJson(res, 200, { url: buildKakaoLoginUrl({ clientId: KAKAO_REST_API_KEY, redirectUri: kakaoLoginRedirectUri(), state }) });
    return true;
  };

  if (req.method === 'POST' && pathname === '/api/auth/kakao/start') {
    if (!checkLoginRateLimit(ip)) { sendJson(res, 429, { error: '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하세요.' }); return true; }
    return start('login', {});
  }

  // 콜백이 남긴 1분짜리 표(HttpOnly 쿠키)를 실제 로그인으로 바꿉니다. 주소창에는 로그인 토큰이 남지 않습니다.
  if (req.method === 'POST' && pathname === '/api/auth/kakao/finish') {
    const ticket = verifyKakaoLoginToken(readCookie(req.headers.cookie, KAKAO_LOGIN_TICKET_COOKIE), ['ticket'], JWT_SECRET);
    res.setHeader('Set-Cookie', kakaoLoginCookie(KAKAO_LOGIN_TICKET_COOKIE, '', 0, secure));
    if (!ticket) { sendJson(res, 401, { error: '카카오 로그인 시간이 지났어요. 다시 시도해 주세요.' }); return true; }
    await ensureKakaoLoginTable();
    const link = (await pgPool.query('UPDATE app_user_kakao_logins SET last_login_at=now() WHERE tenant_id=$1 AND user_key=$2 AND kakao_user_id=$3 RETURNING user_key', [tenantId, ticket.userKey, ticket.kakaoUserId])).rows[0];
    if (!link) { sendJson(res, 401, { error: '카카오 연결이 해제된 계정입니다. 아이디와 비밀번호로 로그인해 주세요.' }); return true; }
    const now = Math.floor(Date.now() / 1000);
    if (link.user_key === 'owner') {
      const token = signToken(sessionClaims({ sub: ADMIN_USER.id, email: ADMIN_USER.email, role: ADMIN_USER.role }, now, SESSION_IDLE_SECONDS));
      addLog({ action: 'login_success', email: ADMIN_USER.email, ip, method: 'kakao', result: 'success' });
      sendJson(res, 200, { token, user: ADMIN_USER, session: sessionInfo(SESSION_IDLE_SECONDS) });
      return true;
    }
    const row = (await pgPool.query('SELECT id, email, name, status FROM app_users WHERE id=$1 AND tenant_id=$2', [link.user_key, tenantId])).rows[0];
    if (!row || row.status !== 'active') {
      addLog({ action: 'login_failed', email: row?.email || '', ip, method: 'kakao', result: 'fail' });
      sendJson(res, 401, { error: inactiveAccountMessage(row?.status) });
      return true;
    }
    const login = await issueMemberLogin(row, now);
    addLog({ action: 'login_success', email: row.email, ip, method: 'kakao', result: 'success' });
    sendJson(res, 200, login);
    return true;
  }

  // 여기부터는 로그인한 본인만: 연결 상태 보기, 연결 시작, 연결 해제
  const user = await resolveRequestUser(req);
  if (!user) { sendJson(res, 401, { error: '인증이 만료되었거나 유효하지 않습니다.' }); return true; }
  const userKey = String(user.id);
  if (req.method === 'GET' && pathname === '/api/auth/kakao/link') {
    await ensureKakaoLoginTable();
    const row = (await pgPool.query('SELECT linked_at, last_login_at FROM app_user_kakao_logins WHERE tenant_id=$1 AND user_key=$2', [tenantId, userKey])).rows[0];
    sendJson(res, 200, { linked: Boolean(row), linkedAt: row?.linked_at || null, lastLoginAt: row?.last_login_at || null });
    return true;
  }
  // 연결하면 새 로그인 방법이 생기는 것이라, 비밀번호 변경처럼 현재 비밀번호를 한 번 확인합니다.
  if (req.method === 'POST' && pathname === '/api/auth/kakao/link/start') {
    if (!checkLoginRateLimit(ip)) { sendJson(res, 429, { error: '시도가 너무 많습니다. 잠시 후 다시 시도하세요.' }); return true; }
    let body;
    try { body = await readJson(req); } catch { sendJson(res, 400, { error: '요청 본문이 올바르지 않습니다.' }); return true; }
    const password = String(body.currentPassword ?? '');
    if (!password) { sendJson(res, 400, { error: '현재 비밀번호를 입력하세요.' }); return true; }
    const ok = user.isOwner
      ? timingSafeStringEqual(password, ADMIN_PASSWORD)
      : verifyUserPassword(password, (await pgPool.query('SELECT password_hash FROM app_users WHERE id=$1', [user.id])).rows[0]?.password_hash);
    if (!ok) {
      addLog({ action: 'kakao_login_link_failed', email: user.email, actorId: user.id, ip, result: 'fail' });
      sendJson(res, 400, { error: '현재 비밀번호가 올바르지 않습니다.', code: 'WRONG_PASSWORD' });
      return true;
    }
    return start('link', { userKey });
  }
  if (req.method === 'DELETE' && pathname === '/api/auth/kakao/link') {
    if (await removeKakaoLoginLink(tenantId, userKey)) addLog({ action: 'kakao_login_unlinked', email: user.email, actorId: user.id, ip, result: 'success' });
    sendJson(res, 200, { ok: true });
    return true;
  }
  sendJson(res, 404, { error: '찾을 수 없는 주소입니다.' });
  return true;
}

/**
 * 아이디·비밀번호가 맞는 계정을 찾습니다(화면 로그인과 Claude 연결이 같이 씁니다).
 * @returns {Promise<{owner:true}|{row:object}|null>} row.status가 active인지는 부르는 쪽에서 확인합니다.
 */
async function findLoginAccount(email, password) {
  // 1) 최초 관리자(owner) 계정 - 환경변수 로그인. 항상 그대로 유지합니다.
  if (ADMIN_EMAIL && ADMIN_PASSWORD && timingSafeStringEqual(email, ADMIN_EMAIL) && timingSafeStringEqual(password, ADMIN_PASSWORD)) return { owner: true };
  // 2) 실제 팀원 계정(app_users) - 비밀번호는 scrypt로 해시되어 있습니다.
  if (!pgPool) return null;
  const tenantId = await getCurrentTenantId();
  const row = (await pgPool.query('SELECT id, email, name, password_hash, status FROM app_users WHERE tenant_id = $1 AND lower(email) = lower($2)', [tenantId, email])).rows[0];
  return row && row.password_hash && verifyUserPassword(password, row.password_hash) ? { row } : null;
}

/* ── Claude 연결(조회 전용 MCP 커넥터) ──────────────────────────────────
   직원이 Claude에서 유니버스 성과를 물어볼 수 있게 하는 연결입니다. 규칙과 도구 목록은 lib/claudeConnector.mjs에 있습니다.
   - /.well-known/oauth-*, /oauth/register, /oauth/authorize, /oauth/token: Claude가 직원 로그인을 받아 가는 절차
   - /mcp: 조회. 요청마다 계정 상태·담당 광고주를 다시 읽으므로 권한을 바꾸면 바로 반영됩니다.
   사용 중지·비밀번호 변경·"로그아웃시키기"를 하면 그 사람의 Claude 연결도 함께 끊깁니다. */
const CONNECTOR_ORIGIN = (process.env.APP_PUBLIC_URL || 'https://app.howtom.co.kr').replace(/\/+$/, '');
const CONNECTOR_ALLOWED_ORIGINS = new Set([CONNECTOR_ORIGIN, ...CONNECTOR_REDIRECT_URIS.map(u => new URL(u).origin)]);
const CONNECTOR_CALLS_PER_MINUTE = 40;
/** DB 연결이 최대 5개라, 화면이 느려지지 않도록 Claude 조회는 동시에 2개까지만 실행합니다. */
const CONNECTOR_CONCURRENCY = 2;
let connectorTableReady = null;
function ensureConnectorTables() {
  connectorTableReady ??= pgPool.query(CONNECTOR_TABLE_SQL).catch(error => { connectorTableReady = null; throw error; });
  return connectorTableReady;
}

function readConnectorBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.removeAllListeners('data'); req.resume(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** 연결을 만든 사람의 지금 계정. 더 이상 쓸 수 없는 계정이면 null. 광고주 계정은 받지 않습니다(회사 직원용). */
async function connectorUser(conn) {
  const iat = Math.floor(new Date(conn.created_at).getTime() / 1000);
  if (conn.user_key === 'owner') {
    if (!ADMIN_PASSWORD || !tagMatches(conn.owner_tag, ownerPasswordTag(ADMIN_PASSWORD, JWT_SECRET))) return null;
    return resolveUserFromClaims({ sub: ADMIN_USER.id, email: ADMIN_USER.email, iat });
  }
  const user = await resolveUserFromClaims({ sub: conn.user_key, iat });
  return user && !user.isAdvertiserAccount ? user : null;
}

/** 그 사람 권한으로 유니버스 GET API를 서버 안에서 부릅니다. 토큰을 만들지 않고, 출퇴근 기록에도 남지 않습니다. */
async function callApiAsUser(user, url) {
  const out = { status: 0, body: null };
  const res = {
    writeHead(status) { out.status = status; },
    end(body) { out.body = body ? JSON.parse(body) : null; },
    getHeader() { return undefined; },
    setHeader() {},
  };
  await handleApi({ method: 'GET', url, headers: {}, internalBody: {}, internalRequester: user }, res, url.split('?')[0]);
  return out;
}

let connectorRunning = 0;
const connectorWaiting = [];
async function withConnectorSlot(fn) {
  if (connectorRunning >= CONNECTOR_CONCURRENCY) await new Promise(resolve => connectorWaiting.push(resolve));
  else connectorRunning += 1;
  try { return await fn(); } finally {
    // 기다리는 요청이 있으면 자리를 그대로 넘겨줍니다.
    const next = connectorWaiting.shift();
    if (next) next(); else connectorRunning -= 1;
  }
}
const connectorCalls = new Map();
function connectorCallAllowed(connectionId) {
  const now = Date.now();
  for (const [k, v] of connectorCalls) if (v.resetAt < now) connectorCalls.delete(k);
  const e = connectorCalls.get(connectionId) || { count: 0, resetAt: now + 60_000 };
  e.count += 1;
  connectorCalls.set(connectionId, e);
  return e.count <= CONNECTOR_CALLS_PER_MINUTE;
}

async function saveConnectorToken(connectionId, kind, seconds, extra = {}) {
  const token = newConnectorToken();
  await pgPool.query(
    `INSERT INTO claude_connection_tokens (token_hash, connection_id, kind, redirect_uri, code_challenge, expires_at)
     SELECT $1, c.id, $3, $4, $5, LEAST(now() + $6 * interval '1 second', c.created_at + $7 * interval '1 second') FROM claude_connections c WHERE c.id = $2`,
    [hashConnectorToken(token), connectionId, kind, extra.redirectUri || null, extra.codeChallenge || null, seconds, CONNECTOR_MAX_SECONDS]);
  return token;
}

async function handleConnectorToken(req, res) {
  const reply = (status, body) => { res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Pragma: 'no-cache' }); res.end(JSON.stringify(body)); };
  const form = new URLSearchParams(await readConnectorBody(req, 32_000));
  const grantType = form.get('grant_type');
  if (grantType !== 'authorization_code' && grantType !== 'refresh_token') return reply(400, { error: 'unsupported_grant_type' });
  if (form.get('resource') && !sameResource(form.get('resource'), CONNECTOR_ORIGIN)) return reply(400, { error: 'invalid_target' });
  const isCode = grantType === 'authorization_code';
  const hash = hashConnectorToken(form.get(isCode ? 'code' : 'refresh_token') || '');
  const kind = isCode ? 'code' : 'refresh';
  const row = (await pgPool.query(
    `SELECT t.redirect_uri, t.code_challenge, t.used_at, t.used_at > now() - $3 * interval '1 second' AS recently_used,
            c.id, c.user_key, c.owner_tag, c.client_id, c.created_at
       FROM claude_connection_tokens t JOIN claude_connections c ON c.id = t.connection_id
      WHERE t.token_hash = $1 AND t.kind = $2 AND t.expires_at > now()`, [hash, kind, CONNECTOR_REFRESH_GRACE_SECONDS])).rows[0];
  if (!row || row.client_id !== form.get('client_id')) return reply(400, { error: 'invalid_grant' });
  if (isCode && (row.redirect_uri !== form.get('redirect_uri') || !pkceMatches(form.get('code_verifier'), row.code_challenge))) return reply(400, { error: 'invalid_grant' });
  const claimed = !row.used_at && (await pgPool.query('UPDATE claude_connection_tokens SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL RETURNING 1', [hash])).rows.length > 0;
  // 이미 쓴 코드·갱신 토큰이 다시 오면 누군가 훔쳐 쓴 것일 수 있어 연결을 통째로 끊습니다.
  // 갱신 응답이 유실돼 바로 다시 보낸 경우(1분 안, 또는 동시에 온 두 요청)만 새로 내줍니다.
  if (!claimed && (isCode || (row.used_at && !row.recently_used))) {
    await pgPool.query('DELETE FROM claude_connections WHERE id=$1', [row.id]);
    return reply(400, { error: 'invalid_grant' });
  }
  if (!await connectorUser(row)) {
    await pgPool.query('DELETE FROM claude_connections WHERE id=$1', [row.id]);
    return reply(400, { error: 'invalid_grant' });
  }
  if (isCode) await pgPool.query('UPDATE claude_connections SET activated_at=now(), last_used_at=now() WHERE id=$1', [row.id]);
  const accessToken = await saveConnectorToken(row.id, 'access', CONNECTOR_ACCESS_SECONDS);
  const refreshToken = await saveConnectorToken(row.id, 'refresh', CONNECTOR_REFRESH_SECONDS);
  return reply(200, { access_token: accessToken, token_type: 'Bearer', expires_in: CONNECTOR_ACCESS_SECONDS, refresh_token: refreshToken, scope: CONNECTOR_SCOPE });
}

async function handleConnectorAuthorize(req, res) {
  const page = (status, options) => { res.writeHead(status, { ...SECURITY_HEADERS, ...CONNECTOR_PAGE_HEADERS }); res.end(connectorLoginPage(options)); };
  const isPost = req.method === 'POST';
  if (!isPost && req.method !== 'GET') return page(405, { error: '지원하지 않는 요청이에요.' });
  const params = isPost ? new URLSearchParams(await readConnectorBody(req, 32_000)) : new URL(req.url, 'http://x').searchParams;
  const { request, fatal, error } = checkAuthorizeRequest(params, CONNECTOR_ORIGIN, JWT_SECRET);
  if (fatal) return page(400, { error: fatal });
  const goBack = result => { res.writeHead(302, { ...SECURITY_HEADERS, 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', Location: authorizeRedirect(request, CONNECTOR_ORIGIN, result) }); res.end(); };
  if (error) return goBack({ error });
  if (!isPost) return page(200, { request });

  const ip = getClientIp(req);
  const email = cleanText(params.get('email'), 200);
  const password = String(params.get('password') || '').slice(0, 500);
  if (!checkLoginRateLimit(ip) || !checkLoginRateLimit(`claude:${email.toLowerCase()}`)) return page(429, { request, email, error: '로그인 시도가 너무 많아요. 1분 뒤에 다시 시도하세요.' });
  const found = email && password ? await findLoginAccount(email, password) : null;
  const fail = message => { addLog({ action: 'login_failed', email, ip, result: 'fail' }); return page(401, { request, email, error: message }); };
  if (!found) return fail('아이디 또는 비밀번호가 올바르지 않아요.');
  if (found.row && found.row.status !== 'active') return fail(inactiveAccountMessage(found.row.status));
  const tenantId = await getCurrentTenantId();
  const userKey = found.owner ? 'owner' : String(found.row.id);
  const ownerTag = found.owner ? ownerPasswordTag(ADMIN_PASSWORD, JWT_SECRET) : null;
  if (!await connectorUser({ user_key: userKey, owner_tag: ownerTag, created_at: new Date() })) return page(403, { request, email, error: '회사 직원 계정만 연결할 수 있어요. 관리자에게 문의하세요.' });
  // 만료된 토큰과, 로그인만 하고 끝까지 연결하지 않은 기록을 이때 함께 치웁니다.
  await pgPool.query('DELETE FROM claude_connection_tokens WHERE expires_at < now()');
  await pgPool.query(`DELETE FROM claude_connections c WHERE c.created_at < now() - interval '1 hour' AND NOT EXISTS (SELECT 1 FROM claude_connection_tokens t WHERE t.connection_id = c.id)`);
  const conn = (await pgPool.query('INSERT INTO claude_connections (tenant_id, user_key, user_id, owner_tag, client_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [tenantId, userKey, found.owner ? null : userKey, ownerTag, request.clientId])).rows[0];
  const code = await saveConnectorToken(conn.id, 'code', CONNECTOR_CODE_SECONDS, { redirectUri: request.redirectUri, codeChallenge: request.codeChallenge });
  addLog({ action: 'claude_connected', email, actorId: userKey, ip, result: 'success' });
  return goBack({ code });
}

async function handleConnectorMcp(req, res) {
  const deny = invalid => {
    res.writeHead(401, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'WWW-Authenticate': connectorChallenge(CONNECTOR_ORIGIN, invalid) });
    res.end(JSON.stringify({ error: invalid ? 'invalid_token' : 'unauthorized' }));
  };
  if (req.headers.origin && !CONNECTOR_ALLOWED_ORIGINS.has(req.headers.origin)) return sendJson(res, 403, { error: 'Origin not allowed' });
  const token = bearerToken(req);
  if (!token) return deny(false);
  const conn = (await pgPool.query(
    `SELECT c.id, c.user_key, c.owner_tag, c.created_at, c.last_used_at FROM claude_connection_tokens t JOIN claude_connections c ON c.id = t.connection_id
      WHERE t.token_hash = $1 AND t.kind = 'access' AND t.expires_at > now()`, [hashConnectorToken(token)])).rows[0];
  const user = conn ? await connectorUser(conn) : null;
  if (!user) return deny(true);
  // 서버가 먼저 보내는 알림이 없어 GET(SSE)·DELETE(세션 종료)는 쓰지 않습니다.
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { error: 'Method Not Allowed' }); }
  const version = req.headers['mcp-protocol-version'];
  if (version && !MCP_VERSIONS.includes(version)) return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: `Bad Request: Unsupported protocol version (supported: ${MCP_VERSIONS.join(', ')})` } });
  let message;
  try { message = JSON.parse(await readConnectorBody(req, 256_000)); } catch (error) { return sendJson(res, error?.status || 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  if (message?.method === 'tools/call') {
    if (!connectorCallAllowed(conn.id)) return sendJson(res, 429, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32000, message: '조회가 너무 많아요. 1분 뒤에 다시 시도하세요.' } });
    pgPool.query('UPDATE claude_connections SET last_used_at=now() WHERE id=$1', [conn.id]).catch(() => {});
  }
  const reply = await handleMcpMessage(message, {
    runTool: (name, args) => withConnectorSlot(() => runConnectorTool(name, args, { today: kstToday(), callApi: url => callApiAsUser(user, url) })),
    onError: (name, error) => console.error('[Claude 연결] 조회 실패:', name, error?.message || error),
  });
  if (!reply) { res.writeHead(202, SECURITY_HEADERS); return res.end(); }
  return sendJson(res, 200, reply);
}

/** 이 라우터가 처리했으면 true */
async function handleConnector(req, res, pathname) {
  const wellKnown = pathname.startsWith('/.well-known/');
  if (!wellKnown && pathname !== CONNECTOR_MCP_PATH && !pathname.startsWith('/oauth/')) return false;
  try {
    if (wellKnown) {
      const metadata = req.method === 'GET' ? connectorMetadata(CONNECTOR_ORIGIN, pathname) : null;
      // 없는 주소에 화면(index.html)을 돌려주면 Claude가 설정 파일로 잘못 읽습니다.
      sendJson(res, metadata ? 200 : 404, metadata || { error: 'Not found' });
      return true;
    }
    if (!pgPool || !JWT_SECRET) { sendJson(res, 503, { error: 'temporarily_unavailable' }); return true; }
    await ensureConnectorTables();
    if (pathname === CONNECTOR_MCP_PATH) await handleConnectorMcp(req, res);
    else if (pathname === '/oauth/authorize') await handleConnectorAuthorize(req, res);
    else if (pathname === '/oauth/token' && req.method === 'POST') await handleConnectorToken(req, res);
    else if (pathname === '/oauth/register' && req.method === 'POST') {
      let body = null;
      try { body = JSON.parse(await readConnectorBody(req, 32_000)); } catch { /* 아래에서 오류로 답합니다 */ }
      const { client, ...error } = registerConnectorClient(body, JWT_SECRET);
      sendJson(res, client ? 201 : 400, client || error);
    } else sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    console.error('[Claude 연결] 처리 실패:', pathname, error?.message || error);
    if (!res.headersSent) sendJson(res, error?.status || 500, { error: 'server_error' }); else res.end();
  }
  return true;
}

async function handleAuth(req, res, pathname) {
  // 로그인 화면에서 카카오 바로 연결: 비밀번호 로그인과 똑같이 확인하고(횟수 제한 포함), 성공하면 카카오계정도 연결합니다.
  // 카카오 쿠키는 /api/auth/kakao 아래로만 보내지므로 주소를 따로 둡니다.
  const connectingKakao = pathname === '/api/auth/kakao/connect';
  if (pathname.startsWith('/api/auth/kakao/') && !connectingKakao) return handleKakaoLogin(req, res, pathname);

  if (req.method === 'POST' && (pathname === '/api/auth/login' || connectingKakao)) {
    const withKakao = async (login, userKey, loginEmail) => {
      if (!connectingKakao) return login;
      const kakao = await connectPendingKakao(req, userKey, loginEmail);
      res.setHeader('Set-Cookie', kakaoLoginCookie(KAKAO_LOGIN_PENDING_COOKIE, '', 0, kakaoLoginRedirectUri().startsWith('https:')));
      return { ...login, kakao };
    };
    if (!JWT_SECRET || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
      sendJson(res, 500, { error: '서버에 로그인 정보가 설정되지 않았습니다. Railway 환경변수(HOWTOM_ADMIN_EMAIL, HOWTOM_ADMIN_PASSWORD, JWT_SECRET)를 확인하세요.' });
      return true;
    }
    const ip = getClientIp(req);
    if (!checkLoginRateLimit(ip)) {
      sendJson(res, 429, { error: '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하세요.' });
      return true;
    }
    let body;
    try { body = await readJson(req); } catch (e) { sendJson(res, 400, { error: e instanceof Error ? e.message : '요청 본문이 올바르지 않습니다.' }); return true; }
    const email = String(body.email ?? '').trim();
    const password = String(body.password ?? '');
    if (!email || !password) { sendJson(res, 400, { error: '아이디와 비밀번호를 입력하세요.' }); return true; }

    const now = Math.floor(Date.now() / 1000);

    const found = await findLoginAccount(email, password);
    if (found?.owner) {
      const token = signToken(sessionClaims({ sub: ADMIN_USER.id, email: ADMIN_USER.email, role: ADMIN_USER.role }, now, SESSION_IDLE_SECONDS));
      addLog({ action: 'login_success', email, ip, result: 'success' });
      sendJson(res, 200, await withKakao({ token, user: ADMIN_USER, session: sessionInfo(SESSION_IDLE_SECONDS) }, 'owner', ADMIN_USER.email));
      return true;
    }

    if (found?.row) {
      const { row } = found;
      if (row.status !== 'active') {
        addLog({ action: 'login_failed', email, ip, result: 'fail' });
        sendJson(res, 401, { error: inactiveAccountMessage(row.status) });
        return true;
      }
      const login = await issueMemberLogin(row, now);
      addLog({ action: 'login_success', email, ip, result: 'success' });
      sendJson(res, 200, await withKakao(login, row.id, row.email));
      return true;
    }

    addLog({ action: 'login_failed', email, ip, result: 'fail' });
    sendJson(res, 401, { error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/auth/me') {
    const user = await resolveRequestUser(req);
    if (!user) { sendJson(res, 401, { error: '인증이 만료되었거나 유효하지 않습니다.' }); return true; }
    if (user.isOwner) { sendJson(res, 200, { user: ADMIN_USER, session: sessionInfo(SESSION_IDLE_SECONDS) }); return true; }
    sendJson(res, 200, { session: sessionInfo(SESSION_IDLE_SECONDS), user: { id: user.id, email: user.email, name: user.name, role: user.permissionKeys.includes('admin.system.manage') ? 'admin' : 'member', advertiser_id: null, permissionKeys: user.permissionKeys, advertiserIds: user.advertiserIds, isOwner: false, isAdvertiserAccount: user.isAdvertiserAccount || false, tier: user.tier ?? null, tierLabel: user.tier != null ? PORTAL_TIER_LABEL[user.tier] : null } });
    return true;
  }

  // 화면을 실제로 쓰는 동안 브라우저가 1분에 한 번쯤 호출해 로그인을 연장합니다.
  // 자동 새로고침(폴링) 요청으로는 연장되지 않고, 사용자가 조작했을 때만 호출됩니다.
  if (req.method === 'POST' && pathname === '/api/auth/refresh') {
    const payload = verifyToken(bearerToken(req));
    const user = payload ? await resolveRequestUser(req) : null;
    const now = Math.floor(Date.now() / 1000);
    if (!payload || !user || !canRefreshSession(payload, now)) {
      sendJson(res, 401, { error: '로그인이 만료되었습니다. 다시 로그인하세요.' });
      return true;
    }
    const base = user.isOwner
      ? { sub: ADMIN_USER.id, email: ADMIN_USER.email, role: ADMIN_USER.role }
      : { sub: payload.sub, email: payload.email };
    const token = signToken(sessionClaims(base, now, SESSION_IDLE_SECONDS, payload.auth_time));
    sendJson(res, 200, { token, session: sessionInfo(SESSION_IDLE_SECONDS) });
    return true;
  }

  // 설정 > 내 정보: 로그인한 팀원·광고주 계정이 현재 비밀번호를 확인한 뒤 직접 비밀번호를 바꿉니다.
  // 바꾸면 다른 기기·탭의 로그인은 끊기고, 지금 화면에는 새 토큰을 내려 줘서 계속 쓸 수 있습니다.
  if (req.method === 'POST' && pathname === '/api/auth/change-password') {
    const user = await resolveRequestUser(req);
    const payload = verifyToken(bearerToken(req));
    if (!user || !payload) { sendJson(res, 401, { error: '인증이 만료되었거나 유효하지 않습니다.' }); return true; }
    if (user.isOwner) { sendJson(res, 400, { error: '최초 관리자 계정의 비밀번호는 Railway 환경변수(HOWTOM_ADMIN_PASSWORD)에서 바꿔야 합니다.', code: 'OWNER_ENV_PASSWORD' }); return true; }
    if (!pgPool) { sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' }); return true; }
    const ip = getClientIp(req);
    if (!checkLoginRateLimit(ip)) { sendJson(res, 429, { error: '시도가 너무 많습니다. 잠시 후 다시 시도하세요.' }); return true; }
    let body;
    try { body = await readJson(req); } catch (e) { sendJson(res, 400, { error: e instanceof Error ? e.message : '요청 본문이 올바르지 않습니다.' }); return true; }
    const currentPassword = String(body.currentPassword ?? '');
    const newPassword = String(body.newPassword ?? '');
    if (!currentPassword) { sendJson(res, 400, { error: '현재 비밀번호를 입력하세요.' }); return true; }
    if (newPassword.length < 8) { sendJson(res, 400, { error: '새 비밀번호는 8자 이상이어야 합니다.' }); return true; }
    if (newPassword.length > 200) { sendJson(res, 400, { error: '새 비밀번호가 너무 깁니다.' }); return true; }
    if (newPassword === currentPassword) { sendJson(res, 400, { error: '지금 비밀번호와 다른 비밀번호를 입력하세요.' }); return true; }
    const row = (await pgPool.query('SELECT id, email, password_hash FROM app_users WHERE id = $1', [user.id])).rows[0];
    if (!row || !row.password_hash || !verifyUserPassword(currentPassword, row.password_hash)) {
      addLog({ action: 'password_change_failed', email: user.email, ip, result: 'fail' });
      sendJson(res, 400, { error: '현재 비밀번호가 올바르지 않습니다.', code: 'WRONG_PASSWORD' });
      return true;
    }
    const upd = await pgPool.query('UPDATE app_users SET password_hash=$2, session_revoked_at=now(), updated_at=now() WHERE id=$1 RETURNING session_revoked_at', [row.id, hashUserPassword(newPassword)]);
    // 끊은 시각과 같은 초에 만든 토큰도 거부되므로, 새 토큰은 그 다음 초로 발급합니다.
    const revokedSec = Math.floor(new Date(upd.rows[0].session_revoked_at).getTime() / 1000);
    const issuedAt = Math.max(Math.floor(Date.now() / 1000), revokedSec + 1);
    const token = signToken(sessionClaims({ sub: row.id, email: row.email }, issuedAt, SESSION_IDLE_SECONDS, payload.auth_time ?? issuedAt));
    addLog({ action: 'password_changed', email: user.email, ip, result: 'success' });
    sendJson(res, 200, { ok: true, token, session: sessionInfo(SESSION_IDLE_SECONDS) });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/signup') {
    // 공개 회원가입 - 누구나 신청은 할 수 있지만, 관리자가 승인(active로 전환)하기 전까지는
    // 로그인이 되지 않습니다(status='pending'). 승인 시점에 역할·담당 광고주 범위를 정합니다.
    if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' }), true;
    const body = await readJson(req);
    const email = cleanText(body.email || '', 200).toLowerCase();
    const name = cleanText(body.name || '', 100);
    const password = String(body.password || '');
    if (!email || !email.includes('@')) { sendJson(res, 400, { error: '올바른 이메일을 입력하세요.' }); return true; }
    if (!name) { sendJson(res, 400, { error: '이름을 입력하세요.' }); return true; }
    if (!password || password.length < 8) { sendJson(res, 400, { error: '비밀번호는 8자 이상이어야 합니다.' }); return true; }
    const tenantId = await getCurrentTenantId();
    try {
      const insert = await pgPool.query(
        `INSERT INTO app_users (tenant_id, email, password_hash, name, status) VALUES ($1,$2,$3,$4,'pending') RETURNING id, email, name, status, created_at`,
        [tenantId, email, hashUserPassword(password), name]
      );
      addLog({ action: 'signup_requested', email, result: 'success' });
      sendJson(res, 201, { ok: true, message: '가입 신청이 접수되었습니다. 관리자 승인 후 로그인하실 수 있습니다.', user: insert.rows[0] });
    } catch (error) {
      if (String(error?.message || '').includes('duplicate')) { sendJson(res, 409, { error: '이미 등록된 이메일입니다.' }); return true; }
      throw error;
    }
    return true;
  }

  // ── 팀원 초대 수락 (로그인 전 공개 API) ─────────────────────────────
  // 초대 링크(/invite#t=토큰)를 연 사람이 먼저 초대 내용을 확인하고(check), 비밀번호를 정해
  // 수락(accept)합니다. 토큰은 URL 경로가 아니라 요청 본문으로만 받습니다.
  if (req.method === 'POST' && (pathname === '/api/auth/invite/check' || pathname === '/api/auth/invite/accept')) {
    if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' }), true;
    const ip = getClientIp(req);
    if (!checkLoginRateLimit(ip)) { sendJson(res, 429, { error: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' }); return true; }
    let body;
    try { body = await readJson(req); } catch (e) { sendJson(res, 400, { error: '요청 본문이 올바르지 않습니다.' }); return true; }
    const token = String(body.token || '');
    const invalidMsg = '초대 링크가 올바르지 않거나 이미 사용됐어요. 관리자에게 새 링크를 요청하세요.';
    if (!looksLikeInviteToken(token)) { sendJson(res, 404, { error: invalidMsg }); return true; }
    const found = await pgPool.query(
      `SELECT u.id, u.tenant_id, u.email, u.name, u.status, u.invite_token_hash, u.invite_expires_at, u.is_advertiser_account, t.name AS company_name
         FROM app_users u LEFT JOIN tenants t ON t.id = u.tenant_id
        WHERE u.invite_token_hash = $1`, [hashInviteToken(token)]);
    const row = found.rows[0];
    const state = inviteState(row);
    if (state === 'invalid') { sendJson(res, 404, { error: invalidMsg }); return true; }
    if (state === 'expired') { sendJson(res, 410, { error: '초대 링크가 만료됐어요. 관리자에게 새 링크를 요청하세요.' }); return true; }
    // 광고주 초대: 그 광고주가 아직 '정보 입력 대기'면 광고주가 자기 정보를 채우는 양식을 보여줍니다.
    let invitedAdvertiser = null;
    if (row.is_advertiser_account) {
      invitedAdvertiser = (await pgPool.query(
        `SELECT a.id, a.name, a.onboarding_status, a.invite_email FROM app_memberships m JOIN advertisers a ON a.id = ANY(m.advertiser_ids)
          WHERE m.user_id = $1 AND a.tenant_id = $2 LIMIT 1`, [row.id, row.tenant_id])).rows[0] || null;
    }
    const needsAdvertiserInfo = invitedAdvertiser?.onboarding_status === ONBOARDING_INVITED;
    if (pathname === '/api/auth/invite/check') {
      const draftName = invitedAdvertiser && invitedAdvertiser.name !== invitedAdvertiser.invite_email && invitedAdvertiser.name !== row.email ? invitedAdvertiser.name : '';
      sendJson(res, 200, {
        email: row.email, name: row.is_advertiser_account && row.name === row.email ? '' : row.name, companyName: row.company_name || 'HOWTOM', expiresAt: row.invite_expires_at,
        kind: row.is_advertiser_account ? 'advertiser' : 'team',
        advertiser: invitedAdvertiser ? { name: needsAdvertiserInfo ? draftName : invitedAdvertiser.name, needsInfo: needsAdvertiserInfo } : null,
      });
      return true;
    }
    if (needsAdvertiserInfo) {
      const checked = validateAdvertiserOnboarding(body);
      if (!checked.ok) { sendJson(res, 400, { error: checked.error }); return true; }
      const v = checked.values;
      const client = await pgPool.connect();
      try {
        await client.query('BEGIN');
        const upd = await client.query(
          `UPDATE app_users SET password_hash=$2, name=$3, status='active', invite_token_hash=NULL, invite_expires_at=NULL, updated_at=now()
            WHERE id=$1 AND status='invited' AND invite_token_hash=$4 RETURNING id, email`,
          [row.id, hashUserPassword(v.password), v.contactName, hashInviteToken(token)]);
        if (!upd.rows.length) { await client.query('ROLLBACK'); sendJson(res, 404, { error: invalidMsg }); return true; }
        const advUpd = await client.query(
          `UPDATE advertisers SET name=$3, business_reg_no=$4, phone=$5, website=$6, industry=$7, address=$8, onboarding_status=$9, invite_email=NULL, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND onboarding_status=$10 RETURNING id`,
          [invitedAdvertiser.id, row.tenant_id, v.companyName, v.businessRegNo, v.phone, v.website, v.industry, v.address, ONBOARDING_ACTIVE, ONBOARDING_INVITED]);
        if (!advUpd.rows.length) { await client.query('ROLLBACK'); sendJson(res, 404, { error: invalidMsg }); return true; }
        // 광고주 > 담당자 화면에도 이 담당자를 넣어 둡니다.
        await client.query(
          `INSERT INTO advertiser_contacts (tenant_id, advertiser_id, name, email, phone, note) VALUES ($1,$2,$3,$4,$5,$6)`,
          [row.tenant_id, invitedAdvertiser.id, v.contactName, row.email, v.phone, '초대 링크에서 광고주가 직접 입력']);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
      addLog({ action: 'advertiser_invite_accepted', advertiserId: String(invitedAdvertiser.id), advertiserName: v.companyName, email: row.email, targetUserId: row.id, targetName: v.contactName, ip, result: 'success' });
      sendJson(res, 200, { ok: true, email: row.email });
      return true;
    }
    const password = String(body.password || '');
    if (password.length < 8) { sendJson(res, 400, { error: '비밀번호는 8자 이상이어야 합니다.' }); return true; }
    const name = cleanText(body.name || '', 100) || row.name;
    // 같은 링크로 두 번 수락되지 않도록 토큰 해시와 상태를 조건으로 한 번에 바꿉니다.
    const upd = await pgPool.query(
      `UPDATE app_users SET password_hash=$2, name=$3, status='active', invite_token_hash=NULL, invite_expires_at=NULL, updated_at=now()
        WHERE id=$1 AND status='invited' AND invite_token_hash=$4 RETURNING id, email`,
      [row.id, hashUserPassword(password), name, hashInviteToken(token)]);
    if (!upd.rows.length) { sendJson(res, 404, { error: invalidMsg }); return true; }
    addLog({ action: 'invite_accepted', email: row.email, targetUserId: row.id, ip, result: 'success' });
    sendJson(res, 200, { ok: true, email: row.email });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/password-reset-request') {
    // 이메일 발송 인프라가 없어서, "요청을 접수해서 관리자에게 보여주고, 관리자가 직접
    // 새 비밀번호를 정해 알려주는" 방식으로 처리합니다. 이 엔드포인트 자체는 계정 존재
    // 여부를 알려주지 않습니다(이메일 목록 추측 공격 방지) - 항상 같은 응답을 줍니다.
    if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' }), true;
    const body = await readJson(req);
    const email = cleanText(body.email || '', 200).toLowerCase();
    if (!email || !email.includes('@')) { sendJson(res, 400, { error: '올바른 이메일을 입력하세요.' }); return true; }
    const tenantId = await getCurrentTenantId();
    const userRow = await pgPool.query('SELECT id FROM app_users WHERE tenant_id=$1 AND lower(email)=lower($2)', [tenantId, email]);
    await pgPool.query(
      `INSERT INTO password_reset_requests (tenant_id, user_id, email) VALUES ($1,$2,$3)`,
      [tenantId, userRow.rows[0]?.id || null, email]
    );
    addLog({ action: 'password_reset_requested', email, result: 'success' });
    sendJson(res, 200, { ok: true, message: '요청이 접수되었습니다. 등록된 계정이면 관리자가 확인 후 비밀번호 재설정을 도와드립니다.' });
    return true;
  }


  return false; // 이 라우터가 처리하지 않는 경로 → 호출부에서 다음 단계로 계속 진행
}


function readJson(req) {
  // 스케줄러 내부 호출(callApiInternally)은 본문을 미리 넣어 둡니다. 이벤트로만 넘기면 핸들러가 readJson 전에
  // await를 거칠 때 data/end가 먼저 지나가 버려 요청이 영원히 멈춥니다(2026-12-17 30분 자동 갱신에서 발견).
  if (req.internalBody !== undefined) return Promise.resolve(req.internalBody);
  return new Promise((resolve, reject) => {
    // 조각(Buffer)을 모은 뒤 한 번에 글자로 바꿉니다. 조각마다 바꾸면 한글처럼 여러 바이트인 글자가
    // 조각 경계에서 잘려 '�'로 깨집니다(2026-12-21 게시판 백업 가져오기에서 발견).
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size > 15_000_000) { req.destroy(); reject(new Error('요청 데이터가 너무 큽니다.')); }
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('JSON 형식이 올바르지 않습니다.')); }
    });
    req.on('error', reject);
  });
}

// 90일 초과 등 오래 걸리는 동기화를 백그라운드에서 실행할 때, 진행 중인 작업을 추적합니다.
// key = `${advertiserId}|${channel}` → { startedAt, days }
const activeBackgroundSyncs = new Map();

async function pgGetMediaAccountForSync(tenantId, advertiserId, channel) {
  const r = await pgQueryWithRetry(
    `SELECT account_id, extra_account_ids, api_key_encrypted, secret_key_encrypted, status FROM media_accounts WHERE tenant_id=$1 AND advertiser_id=$2 AND channel=$3`,
    [tenantId, advertiserId, channel],
    { maxAttempts: 4, label: `media account lookup ${channel}/${advertiserId}` }
  );
  const row = r.rows[0];
  if (!row) return null;
  // account_ids: 연결된 계정 전부(첫 번째가 account_id). Meta만 여러 개를 쓰고, 다른 매체는 account_id 하나입니다.
  return { account_id: row.account_id, account_ids: accountIdsOfRow(row), status: row.status, api_key: decryptSecret(row.api_key_encrypted), secret_key: decryptSecret(row.secret_key_encrypted) };
}

/**
 * 광고계정을 저장하기 전에 매체에 한 번 가볍게 물어보는 확인용 호출입니다(lib/accountVerify.mjs가 부릅니다).
 * 카페24·스마트스토어는 토큰 발급만 봅니다. 상점 정보 조회는 권한 범위가 달라, 주문 수집은 되는 키도 실패할 수 있습니다.
 */
function accountCheckers(tenantId) {
  return {
    naver: t => naverFetchCampaigns({ customerId: t.accountId, apiKey: t.apiKey, secretKey: t.secretKey }),
    cafe24: t => cafe24GetAccessToken(t.accountId, t.apiKey, t.secretKey),
    naver_store: t => naverStoreGetAccessToken(t.apiKey, t.secretKey),
    meta: async t => { for (const id of t.accountIds) await metaGraphGet(`/act_${id}`, { fields: 'id' }); },
    google: async t => { for (const id of t.accountIds) await googleAdsSearch(normalizeGoogleCustomerId(id), 'SELECT customer.id FROM customer LIMIT 1'); },
    kakao: async t => {
      if (!kakaoMomentConfigured()) throw new Error(`카카오모먼트 환경변수가 설정되지 않았습니다: ${kakaoMomentMissingEnv().join(', ')}`);
      const accounts = await kakaoMomentListAdAccounts(await getKakaoMomentToken(tenantId));
      const mine = new Set(accounts.map(a => String(a.account_id)));
      const missing = t.accountIds.filter(id => !mine.has(id));
      if (missing.length) throw new Error(`로그인한 카카오계정에서 광고계정 ${missing.join(', ')}이(가) 보이지 않아요. 그 광고계정의 멤버인지 확인해 주세요.`);
    },
  };
}

/** 새로 연결하거나 바꾸는 계정만 확인합니다. 하나라도 실패하면 던지고, 호출한 쪽은 아무것도 저장하지 않습니다. */
async function verifyIncomingAccounts(tenantId, advertiserId, accounts) {
  for (const incoming of Array.isArray(accounts) ? accounts : []) {
    const current = advertiserId ? await pgGetMediaAccountForSync(tenantId, advertiserId, incoming?.channel) : null;
    const stored = current ? { ...current, extra_account_ids: current.account_ids } : null;
    await verifyAccount(verificationTarget(incoming, stored), accountCheckers(tenantId));
  }
}

/**
 * 캠페인 또는 개별 소재(광고)의 ON/OFF 실행 - 직접 API 호출과 자동화 스케줄러가 공용으로
 * 씁니다. targetType이 'campaign'이면 캠페인 전체를, 'creative'면 개별 소재(광고) 하나만
 * 켜고 끕니다.
 */
/**
 * targetId가 실제로 해당 광고주의 연결된 Meta 광고 계정 소속인지 확인합니다.
 * 판단 로직은 lib/metaOwnership.mjs에 있습니다(DB의 동기화 데이터 → 없으면 Meta에 소속 계정 확인).
 * 확인할 수 없으면 owned=false로 외부 쓰기를 차단합니다.
 */
async function checkMetaTargetOwnership(tenantId, advertiserId, targetId) {
  if (!pgPool) return { owned: false, reason: 'no_db', errors: [] };
  const result = await verifyMetaTargetOwnership({
    tenantId,
    advertiserId,
    targetId,
    query: (sql, params) => pgQueryWithRetry(sql, params, { maxAttempts: 3, label: `meta ownership ${targetId}` }),
    graphGet: metaGraphGet,
  });
  if (result.errors.length) console.warn('[Meta 소속 확인] 조회 오류', { advertiserId, targetId, reason: result.reason, errors: result.errors });
  return result;
}

/**
 * 관리 변경 기록(접속 보안 기록 > 관리 변경·작업)에 누가·무엇으로 했는지 남길 값만 골라냅니다.
 * via: 'manual'(사람이 직접) · 'schedule'(예약 ON/OFF·예산) · 'ai'(AI 추천·조치) · 'performance'(성과 규칙)
 */
function actionLogMeta(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const out = {};
  for (const key of ['actorId', 'actorName', 'via', 'ruleId', 'ruleName', 'ownerId', 'targetName']) {
    const v = meta[key];
    if (v !== undefined && v !== null && v !== '') out[key] = String(v).slice(0, 300);
  }
  return out;
}

/** 사람이 화면에서 직접 바꾼 경우의 기록 값 */
function requesterLogMeta(requester, extra = {}) {
  return { actorId: requester?.id || null, actorName: requester?.name || requester?.email || null, via: 'manual', ...extra };
}

async function toggleAdTargetStatus({ targetType, targetId, channel, advertiserId, targetStatus, logMeta = null }) {
  if (channel === 'meta') {
    if (targetType === 'keyword') { const e = new Error('Meta 광고는 검색 키워드 단위 ON/OFF 개념이 없습니다(오디언스 타겟팅 방식). 캠페인·광고 세트·소재 단위로만 지원합니다.'); e.status = 400; throw e; }
    // 외부 쓰기 전에 targetId가 실제로 이 광고주 소속인지 서버 DB에서 검증합니다.
    // 공유 토큰에 여러 광고 계정 권한이 있어도, 다른 광고주의 대상 ID를 넘기면 차단됩니다.
    const tenantId = await getCurrentTenantId();
    const ownership = await checkMetaTargetOwnership(tenantId, advertiserId, targetId);
    if (!ownership.owned) {
      const e = new Error(ownershipDeniedMessage(ownership, targetId, advertiserId));
      // 조회 오류로 확인하지 못한 경우는 503(다시 시도 가능), 소속이 아닌 경우는 403.
      e.status = ownership.reason === 'db_error' || ownership.reason === 'lookup_error' || ownership.reason === 'no_db' ? 503 : 403;
      throw e;
    }
    // 캠페인·광고 세트·광고(소재) 전부 Meta Graph API에서 같은 패턴(POST /{id} {status})을
    // 씁니다. 실제로 API 호출을 시도합니다 - 지금 연결된 토큰이 ads_read 전용이면 Meta가
    // 권한 오류를 그대로 돌려줄 것이고, 나중에 ads_management 권한 토큰으로 교체되면
    // 별도 코드 수정 없이 바로 작동합니다. 성공을 거짓으로 꾸미지 않습니다.
    try {
      await metaGraphPost(`/${targetId}`, { status: targetStatus === 'on' ? 'ACTIVE' : 'PAUSED' });
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'success', data: { targetStatus } });
      return { ok: true, status: targetStatus };
    } catch (error) {
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'fail', error: error instanceof Error ? error.message : String(error) });
      const e = new Error(error instanceof Error ? `Meta에서 상태 변경을 거부했습니다: ${error.message} (현재 연결된 토큰에 ads_management 권한이 없으면 이 오류가 납니다)` : '상태 변경에 실패했습니다.'); e.status = 502; throw e;
    }
  }
  if (channel === 'naver') {
    const tenantId = await getCurrentTenantId();
    const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver');
    if (!account || account.status !== 'connected' || !account.api_key) { const e = new Error('네이버 계정이 연결되어 있지 않습니다.'); e.status = 400; throw e; }
    const credentials = { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
    // 네이버 검색광고는 캠페인 > 광고그룹(=광고 세트) > 소재/키워드 4단계 전부 같은 방식
    // (userLock 필드)으로 ON/OFF를 지원합니다.
    const NAVER_TARGET_MAP = {
      campaign: { path: 'campaigns', idField: 'nccCampaignId' },
      adset: { path: 'adgroups', idField: 'nccAdgroupId' },
      creative: { path: 'ads', idField: 'nccAdId' },
      keyword: { path: 'keywords', idField: 'nccKeywordId' },
    };
    const mapping = NAVER_TARGET_MAP[targetType] || NAVER_TARGET_MAP.campaign;
    try {
      await naverApiRequest('PUT', `/ncc/${mapping.path}/${targetId}`, { fields: 'userLock' }, credentials, { [mapping.idField]: targetId, userLock: targetStatus === 'off' });
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'success', data: { targetStatus } });
      return { ok: true, status: targetStatus };
    } catch (error) {
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'fail', error: error instanceof Error ? error.message : String(error) });
      const e = new Error(error instanceof Error ? `네이버에서 상태 변경을 거부했습니다: ${error.message}` : '상태 변경에 실패했습니다.'); e.status = 502; throw e;
    }
  }
  if (channel === 'google') {
    if (!['campaign', 'adset'].includes(targetType)) { const e = new Error('구글은 캠페인·광고그룹 단위 ON/OFF만 지원합니다.'); e.status = 400; throw e; }
    // 광고주에 연결된 고객 ID 아래 리소스만 바꿀 수 있습니다(다른 계정 ID를 넣으면 구글이 거부합니다).
    const customerId = await googleCustomerIdForAdvertiser(advertiserId);
    const id = googleNumericId(targetId, targetType === 'adset' ? '광고그룹 ID' : '캠페인 ID');
    const resource = targetType === 'adset' ? 'adGroups' : 'campaigns';
    try {
      await googleAdsMutate(customerId, resource, { resourceName: `customers/${customerId}/${resource}/${id}`, status: targetStatus === 'on' ? 'ENABLED' : 'PAUSED' }, 'status');
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'success', data: { targetStatus } });
      return { ok: true, status: targetStatus };
    } catch (error) {
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'fail', error: error instanceof Error ? error.message : String(error) });
      const e = new Error(error instanceof Error ? `구글에서 상태 변경을 거부했습니다: ${error.message}` : '상태 변경에 실패했습니다.'); e.status = 502; throw e;
    }
  }
  if (channel === 'kakao') {
    // 광고주에 연결된 카카오모먼트 광고계정을 adAccountId 헤더로 보내므로, 다른 계정의 캠페인 번호는 카카오가 거부합니다.
    const request = kakaoOnOffRequest(targetType, targetId, targetStatus);
    const tenantId = await getCurrentTenantId();
    const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'kakao');
    const adAccountId = account?.status === 'connected' ? normalizeKakaoAdAccountId(account.account_id) : null;
    if (!adAccountId) { const e = new Error('이 광고주에 카카오모먼트 광고계정이 연결되어 있지 않습니다.'); e.status = 400; throw e; }
    const token = await getKakaoMomentToken(tenantId);
    try {
      await kakaoMomentWrite(request.path, { token, adAccountId, bodyText: request.bodyText });
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'success', data: { targetStatus } });
      return { ok: true, status: targetStatus };
    } catch (error) {
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_toggle', advertiserId, channel, targetType, targetId, result: 'fail', error: error instanceof Error ? error.message : String(error) });
      const e = new Error(error instanceof Error ? `카카오에서 상태 변경을 거부했습니다: ${error.message}` : '상태 변경에 실패했습니다.'); e.status = error?.status === 401 ? 401 : 502; throw e;
    }
  }
  const e = new Error(`${channel} 매체는 아직 ON/OFF 변경을 지원하지 않습니다.`); e.status = 400; throw e;
}
/**
 * 소재 화면은 매체가 아니라 상태 표(ad_entity_status)를 읽으므로, 켜고 끈 결과를 바로 남깁니다.
 * 남기지 않으면 다음 동기화 때까지 끈 소재가 "운영 중"으로 보입니다. 저장이 실패해도 매체 변경은 이미 끝난 상태라 기록만 남깁니다.
 */
async function saveCreativeStatus({ advertiserId, channel, id, name, status }) {
  try {
    await pgPool.query(
      `INSERT INTO ad_entity_status (tenant_id, advertiser_id, channel, entity_type, entity_id, entity_name, status, checked_at)
       VALUES ($1,$2,$3,'creative',$4,$5,$6,now())
       ON CONFLICT (tenant_id, advertiser_id, channel, entity_type, entity_id)
       DO UPDATE SET status=EXCLUDED.status, entity_name=COALESCE(EXCLUDED.entity_name, ad_entity_status.entity_name), checked_at=now()`,
      [await getCurrentTenantId(), advertiserId, channel, String(id), name || null, status]);
  } catch (error) {
    console.error('[소재 ON/OFF] 상태 저장 실패:', error?.message || error);
  }
}
/** 하위 호환용 - 캠페인 전용 호출부에서 그대로 씁니다. */
async function toggleCampaignStatus({ campaignId, channel, advertiserId, targetStatus }) {
  return toggleAdTargetStatus({ targetType: 'campaign', targetId: campaignId, channel, advertiserId, targetStatus });
}

/**
 * 캠페인 예산을 Meta / 네이버 API로 즉시 변경합니다.
 * budgetType: 'daily'(일 예산) | 'total'(총 예산)
 * budget: 원화 정수 (KRW)
 */
async function updateCampaignBudget({ campaignId, targetType = 'campaign', channel, advertiserId, budget, budgetType, logMeta = null }) {
  const amount = Math.round(Number(budget));
  if (!Number.isFinite(amount) || amount <= 0) throw Object.assign(new Error('유효하지 않은 예산 금액입니다.'), { status: 400 });

  if (channel === 'meta') {
    // campaign 또는 adset(광고세트) 모두 같은 Meta API 패턴으로 업데이트합니다.
    const field = budgetType === 'total' ? 'lifetime_budget' : 'daily_budget';
    try {
      await metaGraphPost(`/${campaignId}`, { [field]: String(amount) });
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_budget_update', advertiserId, channel, targetId: campaignId, result: 'success', data: { budget: amount, budgetType, targetType } });
      return { ok: true, budget: amount, budgetType };
    } catch (error) {
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_budget_update', advertiserId, channel, targetId: campaignId, result: 'fail', error: error instanceof Error ? error.message : String(error) });
      throw Object.assign(new Error(`Meta 예산 변경 실패: ${error instanceof Error ? error.message : error}`), { status: 502 });
    }
  }

  if (channel === 'naver') {
    const tenantId = await getCurrentTenantId();
    const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver');
    if (!account || account.status !== 'connected' || !account.api_key) {
      throw Object.assign(new Error('네이버 계정이 연결되어 있지 않습니다.'), { status: 400 });
    }
    const credentials = { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
    try {
      if (targetType === 'adset') {
        // 광고그룹 예산 변경: PUT /ncc/adgroups/{id}
        await naverApiRequest('PUT', `/ncc/adgroups/${campaignId}`, { fields: 'budget' }, credentials, {
          nccAdgroupId: campaignId,
          budget: amount,
        });
      } else {
        // 캠페인 예산 변경: PUT /ncc/campaigns/{id}
        await naverApiRequest('PUT', `/ncc/campaigns/${campaignId}`, { fields: 'budget' }, credentials, {
          nccCampaignId: campaignId,
          budget: amount,
        });
      }
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_budget_update', advertiserId, channel, targetId: campaignId, result: 'success', data: { budget: amount, budgetType, targetType } });
      return { ok: true, budget: amount, budgetType };
    } catch (error) {
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_budget_update', advertiserId, channel, targetId: campaignId, result: 'fail', error: error instanceof Error ? error.message : String(error) });
      throw Object.assign(new Error(`네이버 예산 변경 실패: ${error instanceof Error ? error.message : error}`), { status: 502 });
    }
  }

  if (channel === 'google') {
    // 구글은 예산이 캠페인 예산(campaign_budget)에만 있습니다. 광고그룹에는 예산이 없습니다.
    if (targetType === 'adset') throw Object.assign(new Error('구글 광고그룹에는 예산이 없습니다. 캠페인 예산을 수정해 주세요.'), { status: 400 });
    const customerId = await googleCustomerIdForAdvertiser(advertiserId);
    const id = googleNumericId(campaignId, '캠페인 ID');
    try {
      const rows = await googleAdsSearch(customerId, `SELECT campaign_budget.resource_name, campaign_budget.explicitly_shared FROM campaign WHERE campaign.id = ${id}`);
      const budgetInfo = rows[0]?.campaignBudget;
      if (!budgetInfo?.resourceName) throw Object.assign(new Error('이 캠페인의 예산 정보를 찾지 못했습니다.'), { status: 404 });
      if (budgetInfo.explicitlyShared) throw Object.assign(new Error('공유 예산을 쓰는 캠페인입니다. 다른 캠페인에도 영향을 주므로 구글 광고 화면에서 직접 수정해 주세요.'), { status: 400 });
      await googleAdsMutate(customerId, 'campaignBudgets', { resourceName: budgetInfo.resourceName, amountMicros: String(amount * 1000000) }, 'amount_micros');
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_budget_update', advertiserId, channel, targetId: campaignId, result: 'success', data: { budget: amount, budgetType: 'daily', targetType } });
      return { ok: true, budget: amount, budgetType: 'daily' };
    } catch (error) {
      addLog({ ...actionLogMeta(logMeta), action: 'campaign_budget_update', advertiserId, channel, targetId: campaignId, result: 'fail', error: error instanceof Error ? error.message : String(error) });
      if (error?.status === 400 || error?.status === 404) throw error;
      throw Object.assign(new Error(`구글 예산 변경 실패: ${error instanceof Error ? error.message : error}`), { status: 502 });
    }
  }

  throw Object.assign(new Error(`${channel} 매체는 예산 변경을 지원하지 않습니다.`), { status: 400 });
}

/**
 * 오늘 동기화(캠페인 관리 '동기화' / 광고세트 '새로고침') 전용: 소재 성과 숫자만 덮어씁니다.
 * 정식 동기화의 upsertCreativeDailyMetrics는 썸네일·문구까지 같이 덮어써서, 썸네일 조회를 생략한
 * 가벼운 오늘 동기화에서 쓰면 기존 썸네일이 지워집니다. 그래서 이미 있는 행은 성과 숫자만 바꿉니다.
 */
async function upsertCreativeMetricsOnly(tenantId, advertiserId, channel, rows) {
  const valid = (rows || []).filter(r => r.date && r.adId);
  if (!valid.length) return;
  const metricNumber = (value) => Number(value || 0) || 0;
  await pgQueryWithRetry(
    `INSERT INTO creative_daily_metrics (tenant_id, advertiser_id, channel, campaign_id, campaign_name, campaign_type, adgroup_id, adgroup_name, ad_id, ad_name, date, impressions, clicks, spend, db_count, purchases, revenue, title, body, media_type, add_to_cart, complete_registration, initiate_checkout, unconfirmed_count)
     SELECT $1, $2, $3, cid, cname, ctype, agid, agname, aid, aname, d, imp, clk, sp, dbc, pur, rev, ttl, bdy, mtype, atc, creg, ichk, unc
     FROM UNNEST($4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::date[], $12::bigint[], $13::bigint[], $14::numeric[], $15::bigint[], $16::bigint[], $17::numeric[], $18::text[], $19::text[], $20::text[], $21::bigint[], $22::bigint[], $23::bigint[], $24::bigint[])
       AS t(cid, cname, ctype, agid, agname, aid, aname, d, imp, clk, sp, dbc, pur, rev, ttl, bdy, mtype, atc, creg, ichk, unc)
     ON CONFLICT (advertiser_id, channel, ad_id, date) DO UPDATE SET
       campaign_id=EXCLUDED.campaign_id, adgroup_id=EXCLUDED.adgroup_id, adgroup_name=EXCLUDED.adgroup_name, ad_name=EXCLUDED.ad_name,
       impressions=EXCLUDED.impressions, clicks=EXCLUDED.clicks, spend=EXCLUDED.spend,
       db_count=EXCLUDED.db_count, purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue,
       add_to_cart=EXCLUDED.add_to_cart, complete_registration=EXCLUDED.complete_registration, initiate_checkout=EXCLUDED.initiate_checkout,
       unconfirmed_count=EXCLUDED.unconfirmed_count, updated_at=now()`,
    [tenantId, advertiserId, channel,
     valid.map(r => r.campaignId || ''), valid.map(r => r.campaignName || ''), valid.map(r => r.campaignType || ''), valid.map(r => r.adgroupId || ''), valid.map(r => r.adgroupName || ''),
     valid.map(r => String(r.adId)), valid.map(r => r.adName || String(r.adId)), valid.map(r => r.date),
     valid.map(r => metricNumber(r.impressions)), valid.map(r => metricNumber(r.clicks)), valid.map(r => metricNumber(r.spend)),
     valid.map(r => metricNumber(r.dbCount)), valid.map(r => metricNumber(r.purchases)), valid.map(r => metricNumber(r.revenue)),
     valid.map(r => r.title || ''), valid.map(r => r.body || ''), valid.map(r => r.mediaType || null),
     valid.map(r => metricNumber(r.addToCart)), valid.map(r => metricNumber(r.completeRegistration)), valid.map(r => metricNumber(r.initiateCheckout)),
     valid.map(r => metricNumber(r.unconfirmed))]
  );
}

/** 네이버: 캠페인 하나의 광고그룹 → 소재만 골라 일별 성과를 가져옵니다(계정 전체 소재를 도는 naverFetchCreativeDailyMetrics의 가벼운 버전). */
async function naverFetchCampaignAdDailyMetrics(credentials, campaignId, since, until) {
  const adgroups = await naverApiRequest('GET', '/ncc/adgroups', { nccCampaignId: campaignId }, credentials).catch(() => []);
  const ads = [];
  await mapWithConcurrency(Array.isArray(adgroups) ? adgroups : [], 4, async ag => {
    const rows = await naverApiRequest('GET', '/ncc/ads', { nccAdgroupId: ag.nccAdgroupId }, credentials).catch(() => []);
    if (Array.isArray(rows)) for (const a of rows.slice(0, 300)) ads.push({ ...a, adgroupId: ag.nccAdgroupId, adgroupName: ag.name || '' });
  });
  const out = [];
  await mapWithConcurrency(ads, 6, async ad => {
    const stats = await naverStatsForIdsDaily(credentials, [ad.nccAdId], since, until);
    for (const row of stats) {
      const conversions = splitNaverConversions(row);
      out.push({
        date: row.date, campaignId, adgroupId: ad.adgroupId, adgroupName: ad.adgroupName,
        adId: ad.nccAdId, adName: ad.ad?.headline || ad.ad?.description || ad.nccAdId,
        impressions: Number(row.impCnt || 0), clicks: Number(row.clkCnt || 0), spend: Number(row.salesAmt || 0),
        dbCount: conversions.dbCount, purchases: conversions.purchases, revenue: conversions.revenue,
        addToCart: conversions.addToCart, completeRegistration: conversions.completeRegistration, initiateCheckout: conversions.initiateCheckout,
        unconfirmed: conversions.unconfirmed, mediaType: 'text', title: ad.ad?.headline || '', body: ad.ad?.description || '',
      });
    }
  });
  return out;
}

// 캠페인 관리 '동기화'(오늘 데이터) 중복 실행 방지용 - 같은 사용자가 연달아 눌러도 한 번만 돕니다.
const activeTodaySyncs = new Set();
// 오늘치 동기화가 광고주별로 마지막에 끝난 시각(ms). 홈 "새로고침" 버튼의 5분 쿨다운에 씁니다.
// 30분 자동 갱신도 여기에 기록되므로, 방금 자동으로 받았으면 버튼도 잠시 쉬게 됩니다. 키 '*'는 "전체 보기"입니다.
const todaySyncLastRunAt = new Map();
let scheduledTodaySyncRunning = false;
async function handleApi(req, res, pathname) {
  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      const db = readDb();
      return sendJson(res, 200, {
        ok: true,
        service: 'howtom-universe-backend',
        publicRuntime: isPublicRuntime,
        authBackendImplemented: true,
        storage: DATA_DIR === path.join(baseDir, '.data') ? 'local-file' : 'mounted-volume',
        zeroState: db.advertisers.length === 0 && db.blogProjects.length === 0,
      });
    }

    // ── 썸네일 이미지 프록시 (인증 불필요 — <img> 태그는 JWT를 못 보냄) ──
    // 로그인 없이 열리는 주소라 Meta·인스타그램 이미지 서버 주소(url=)만 받아 그곳으로만 보냅니다.
    // 예전에는 adId=로 아무 광고의 이미지를 찾아 주고, url=로 아무 사이트로나 보낼 수 있었습니다.
    // 광고 번호로 이미지를 찾는 일은 로그인과 광고주 범위를 확인하는 /api/creative-thumb-url이 맡습니다.
    if (req.method === 'GET' && pathname === '/api/proxy-thumb') {
      const q = new URL(req.url, 'http://x').searchParams;
      const imageUrl = q.get('url') || '';
      if (!imageUrl) return sendJson(res, 400, { error: 'url이 필요합니다.' });
      if (!isMetaImageUrl(imageUrl)) return sendJson(res, 400, { error: 'Meta 이미지 주소만 열 수 있습니다.' });
      res.writeHead(302, {
        'Location': imageUrl,
        'Cache-Control': 'public, max-age=3600',
      });
      res.end();
      return;
    }

    // 부정클릭차단 추적 스크립트·클릭 수집(광고주 랜딩 페이지에서 로그인 없이 호출)
    if (pathname.startsWith('/api/cg/') && await handleClickGuardPublic(req, res, pathname)) return;

    // 카카오모먼트 비즈니스 로그인 콜백 (카카오가 브라우저를 이 주소로 돌려보냅니다 — 로그인 토큰 없이 열림)
    // 서명된 state(10분 유효, 누가 언제 요청했는지)를 확인한 뒤에만 토큰을 받아 저장합니다.
    if (req.method === 'GET' && pathname === KAKAO_MOMENT_CALLBACK_PATH) {
      const q = new URL(req.url, 'http://x').searchParams;
      const back = (params) => {
        res.writeHead(302, { Location: `/ad-accounts/connections?${new URLSearchParams(params)}`, 'Cache-Control': 'no-store' });
        res.end();
      };
      try {
        if (q.get('error')) return back({ kakao_error: cleanText(q.get('error_description') || q.get('error') || '카카오 로그인이 취소됐습니다.', 200) });
        const state = verifyKakaoState(q.get('state') || '', JWT_SECRET);
        if (!state) return back({ kakao_error: '로그인 요청이 만료됐거나 올바르지 않습니다. 다시 시도해 주세요.' });
        const code = q.get('code') || '';
        if (!code) return back({ kakao_error: '카카오에서 인증 코드를 받지 못했습니다.' });
        if (!kakaoMomentConfigured() || !ENCRYPTION_KEY || !pgPool) return back({ kakao_error: `서버 설정이 빠졌습니다: ${kakaoMomentMissingEnv().join(', ') || 'DATABASE_URL'}` });
        const tokenRes = await fetch(`${KAKAO_AUTH_BASE}/oauth/business/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
          body: kakaoTokenRequestBody({ clientId: KAKAO_REST_API_KEY, clientSecret: KAKAO_CLIENT_SECRET, redirectUri: kakaoMomentRedirectUri(), code }),
          signal: AbortSignal.timeout(20_000),
        });
        const tokenBody = await tokenRes.json().catch(() => ({}));
        if (!tokenRes.ok || !tokenBody.access_token) {
          console.warn('[카카오모먼트] 토큰 발급 실패:', tokenRes.status, tokenBody?.error_code || tokenBody?.error);
          return back({ kakao_error: cleanText(tokenBody.error_description || tokenBody.msg || `토큰 발급 실패(${tokenRes.status})`, 200) });
        }
        let info = null;
        try {
          const infoRes = await fetch(`${KAKAO_API_BASE}/v1/business/tokeninfo`, { headers: { Authorization: `Bearer ${tokenBody.access_token}` }, signal: AbortSignal.timeout(20_000) });
          info = infoRes.ok ? await infoRes.json() : null;
        } catch { info = null; }
        const tenantId = state.tenantId || await getCurrentTenantId();
        await pgPool.query(
          `INSERT INTO kakao_moment_auth (tenant_id, access_token_encrypted, token_user_id, scope, ad_account_ids, connected_by, connected_at, last_error)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, now(), NULL)
           ON CONFLICT (tenant_id) DO UPDATE SET access_token_encrypted=EXCLUDED.access_token_encrypted, token_user_id=EXCLUDED.token_user_id,
             scope=EXCLUDED.scope, ad_account_ids=EXCLUDED.ad_account_ids, connected_by=EXCLUDED.connected_by, connected_at=now(), last_error=NULL`,
          [tenantId, encryptSecret(tokenBody.access_token), info?.user_id ? String(info.user_id) : null, cleanText(tokenBody.scope || '', 300) || null,
            JSON.stringify(momentAccountsFromTokenInfo(info)), cleanText(state.userId || '', 80) || null]
        );
        return back({ kakao: 'connected' });
      } catch (error) {
        console.error('[카카오모먼트] 콜백 처리 실패:', error?.message || error);
        return back({ kakao_error: '카카오 연결 처리 중 오류가 났습니다.' });
      }
    }

    if (await handleAuth(req, res, pathname)) return;



    // 공개 운영 API는 로그인 토큰을 필수로 사용합니다. localhost의 데모 API도
    // 데이터용 엔드포인트에서는 더 이상 샘플 응답을 만들지 않습니다.
    // Task 1: JWT 서명 확인만 하던 isAuthorizedRequest 대신, DB에서 사용자 상태·멤버십을
    // 함께 확인하는 resolveRequestUser를 사용합니다. 결과는 req.requester에 캐시합니다.
    // internalRequester는 서버 안에서 만든 요청(callApiAsUser)에만 있습니다. 바깥에서 온 HTTP 요청으로는 넣을 수 없습니다.
    req.requester = req.internalRequester || await resolveRequestUser(req);
    if (!req.requester) return sendJson(res, 401, { error: '로그인이 필요합니다.' });
    // 근태관리: 회사 직원이 유니버스를 쓰면 그날 처음 쓴 시각(사무실 IP면 출근)과 마지막으로 쓴 시각을 남깁니다(1분에 한 번).
    if (pgPool && !req.internalRequester && isCompanyStaff(req.requester)) touchAttendance(req, req.requester).catch(err => console.warn('[근태] 기록 실패:', err?.message || err));

    // 데이터를 다루는 API(광고주·매체·키워드·소재 등)는 전부 Postgres(pgPool)를 직접 사용합니다.
    // DATABASE_URL이 설정되지 않은 환경(예: 로컬에서 npm run dev만 실행한 경우)에서는 pgPool이
    // null이라, 이 API들을 호출하면 "Cannot read properties of null (reading 'query')" 같은
    // 알아보기 어려운 크래시로 죽습니다. 마이그레이션 상태 조회처럼 pgPool 없이도 응답해야 하는
    // 극소수 엔드포인트만 예외로 남기고, 나머지 데이터 API는 여기서 미리 막아 이유를 알려줍니다.
    const PG_OPTIONAL_PATHS = new Set(['/api/admin/migration-status', '/api/admin/migrate-to-postgres']);
    if (!pgPool && !PG_OPTIONAL_PATHS.has(pathname)) {
      return sendJson(res, 503, { error: 'DATABASE_URL이 설정되지 않았습니다. 로컬 개발 환경이라면 .env에 DATABASE_URL을 채우거나, Railway에 Postgres를 연결한 뒤 관리자 > 마이그레이션에서 데이터를 옮겨주세요.' });
    }

    // ---- PostgreSQL 마이그레이션 (SaaS 전환 1단계) --------------------------------------
    // 원본 JSON 파일은 전혀 건드리지 않습니다. 몇 번을 실행해도 안전합니다(ON CONFLICT 처리).
    // 스키마 변경·데이터 복사가 일어나는 매우 민감한 작업이라, 관리자(owner 또는
    // admin.system.manage 권한)만 실행할 수 있도록 제한합니다 - 예전엔 인증 확인 자체가
    // 없어서 로그인 없이도 누구나 호출할 수 있었습니다.
    if (req.method === 'GET' && pathname === '/api/admin/migration-status') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (denyUnlessPermitted(res, requester, 'admin.system.manage')) return true;
      return sendJson(res, 200, {
        databaseConfigured: Boolean(pgPool),
        encryptionKeyConfigured: Boolean(ENCRYPTION_KEY),
      });
    }
    if (req.method === 'POST' && pathname === '/api/admin/migrate-to-postgres') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (denyUnlessPermitted(res, requester, 'admin.system.manage')) return true;
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      if (!ENCRYPTION_KEY) return sendJson(res, 400, { error: 'SECRET_ENCRYPTION_KEY가 설정되지 않았습니다(64자 16진수).' });
      try {
        const json = readDb();
        const log = [];

        log.push('스키마를 생성합니다...');
        const schemaSql = fs.readFileSync(path.join(baseDir, 'db', 'schema.sql'), 'utf8');
        await pgPool.query(schemaSql);
        // 광고·문서·영상 generate 결과 캐싱을 위한 컬럼 추가(이미 있으면 무시)
        await pgPool.query(`ALTER TABLE usage_events ADD COLUMN IF NOT EXISTS result JSONB`);
        // AI 분석 지침 커스텀 프롬프트를 테넌트별로 저장합니다.
        await pgPool.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ai_guidelines JSONB`);

        // 예전에 잘못 번역되어 저장된 CTA 문구('지금 쇼핑하기')를 정확한 번역('지금 구매하기')으로 일괄 수정합니다.
        // 여러 번 실행해도 안전합니다(이미 고쳐진 값은 조건에 안 걸려 그냥 넘어갑니다).
        const ctaFixResult = await pgPool.query(`UPDATE creative_daily_metrics SET cta = '지금 구매하기' WHERE cta = '지금 쇼핑하기'`);
        if (ctaFixResult.rowCount) log.push(`CTA 문구 정정: '지금 쇼핑하기' → '지금 구매하기' (${ctaFixResult.rowCount}건)`);

        log.push('테넌트(고객사)를 생성합니다...');
        const tenantName = ADMIN_USER.name ? `${ADMIN_USER.name}의 회사` : '하우투엠';
        const tenantRes = await pgPool.query(
          `INSERT INTO tenants (name, slug, plan, max_advertisers, max_members, max_media_accounts, monthly_ai_limit, can_use_automation, can_use_client_portal)
           VALUES ($1, 'howtom', 'agency', 999, 999, 999, 999999, true, true)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id, advertisers_migrated_at`,
          [tenantName]
        );
        const tenantId = tenantRes.rows[0].id;

        log.push('관리자 계정을 만듭니다...');
        const passwordHash = await hashPassword(ADMIN_PASSWORD);
        const userRes = await pgPool.query(
          `INSERT INTO users (email, password_hash, name) VALUES ($1,$2,$3)
           ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id`,
          [ADMIN_EMAIL, passwordHash, ADMIN_USER.name || '관리자']
        );
        const userId = userRes.rows[0].id;
        await pgPool.query(`INSERT INTO tenant_members (tenant_id, user_id, role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING`, [tenantId, userId]);

        // 예전에 마이그레이션을 여러 번 눌러서 생긴 중복 광고주를 정리합니다.
        // 같은 이름이 여러 개면, 실제 성과 데이터(daily_metrics)가 가장 많이 붙어있는 것만 남기고 나머지는 지웁니다.
        const dupRes = await pgPool.query(
          `SELECT a.id, a.name, COUNT(dm.id) as metric_count
           FROM advertisers a LEFT JOIN daily_metrics dm ON dm.advertiser_id = a.id
           WHERE a.tenant_id = $1 GROUP BY a.id, a.name ORDER BY a.name, metric_count DESC`,
          [tenantId]
        );
        const seenNames = new Set(); const toDelete = [];
        for (const row of dupRes.rows) {
          if (seenNames.has(row.name)) toDelete.push(row.id); else seenNames.add(row.name);
        }
        if (toDelete.length) {
          await pgPool.query(`DELETE FROM advertisers WHERE id = ANY($1::uuid[])`, [toDelete]);
          log.push(`중복 광고주 ${toDelete.length}개 정리`);
        }

        const migratedBefore = Boolean(tenantRes.rows[0].advertisers_migrated_at);
        const advertiserIdMap = new Map();
        if (migratedBefore) {
          // 이미 한 번 이전을 마쳤으면, 광고주를 다시 만들지 않습니다. 원본 JSON 파일은 절대
          // 건드리지 않기 때문에, 여기서 다시 만들면 사용자가 화면에서 삭제한 광고주가
          // '마이그레이션 실행'을 누를 때마다 되살아나는 문제가 생깁니다. 대신 이름 기준으로
          // 지금 Postgres에 실제로 있는 광고주만 찾아 매핑합니다(삭제된 광고주는 자연히 제외됨).
          log.push('광고주는 이미 이전을 마쳐 다시 만들지 않습니다(삭제한 광고주가 되살아나지 않도록).');
          for (const adv of json.advertisers || []) {
            const existing = await pgPool.query(`SELECT id FROM advertisers WHERE tenant_id=$1 AND name=$2 LIMIT 1`, [tenantId, adv.name]);
            if (existing.rows[0]) advertiserIdMap.set(adv.id, existing.rows[0].id);
          }
        } else {
          log.push('광고주 및 매체 연동 정보를 옮깁니다...');
          for (const adv of json.advertisers || []) {
            // 같은 이름의 광고주가 이미 있으면 새로 만들지 않고 그 광고주를 그대로 씁니다(중복 생성 방지).
            const existing = await pgPool.query(`SELECT id FROM advertisers WHERE tenant_id=$1 AND name=$2 LIMIT 1`, [tenantId, adv.name]);
            let newAdvId;
            if (existing.rows[0]) {
              newAdvId = existing.rows[0].id;
              await pgPool.query(
                `UPDATE advertisers SET monthly_budget=$3, brand_color=$4, industry=$5, website=$6, phone=$7, address=$8, updated_at=now() WHERE id=$1 AND tenant_id=$2`,
                [newAdvId, tenantId, adv.monthly_budget || 0, adv.brand_color || null, adv.industry || null, adv.website || null, adv.phone || null, adv.address || null]
              );
            } else {
              const advRes = await pgPool.query(
                `INSERT INTO advertisers (tenant_id, name, monthly_budget, brand_color, industry, website, phone, address)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
                [tenantId, adv.name, adv.monthly_budget || 0, adv.brand_color || null, adv.industry || null, adv.website || null, adv.phone || null, adv.address || null]
              );
              newAdvId = advRes.rows[0].id;
            }
            advertiserIdMap.set(adv.id, newAdvId);
            for (const acc of adv.accounts || []) {
              await pgPool.query(
                `INSERT INTO media_accounts (tenant_id, advertiser_id, channel, status, account_id, api_key_encrypted, secret_key_encrypted, last_synced_at, last_row_count, last_sync_error)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
                 ON CONFLICT (advertiser_id, channel) DO UPDATE SET status = EXCLUDED.status`,
                [tenantId, newAdvId, acc.channel, acc.status || 'connected', acc.account_id || null,
                 encryptSecret(acc.api_key), encryptSecret(acc.secret_key),
                 acc.last_synced_at || null, acc.last_row_count || null, acc.last_sync_error || null]
              );
            }
          }
          await pgPool.query(`UPDATE tenants SET advertisers_migrated_at = now() WHERE id = $1`, [tenantId]);
        }
        log.push(`광고주 ${advertiserIdMap.size}개 이전 완료`);

        async function copyMetrics(rows, table, columns, valueFn) {
          let count = 0;
          for (const row of rows || []) {
            const newAdvId = advertiserIdMap.get(row.advertiserId);
            if (!newAdvId) continue;
            const values = valueFn(row, newAdvId);
            const placeholders = values.map((_, i) => `$${i + 1}`).join(',');
            await pgPool.query(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`, values);
            count++;
          }
          return count;
        }

        const dmCount = await copyMetrics(json.dailyMetrics, 'daily_metrics',
          ['tenant_id','advertiser_id','channel','date','impressions','clicks','spend','db_count','purchases','revenue'],
          (r, advId) => [tenantId, advId, r.channel, r.date, r.impressions||0, r.clicks||0, r.spend||0, r.dbCount||0, r.purchases||0, r.revenue||0]);
        log.push(`계정 일별 성과 ${dmCount}건`);

        const cpmCount = await copyMetrics(json.campaignMetrics, 'campaign_daily_metrics',
          ['tenant_id','advertiser_id','channel','campaign_id','campaign_name','date','impressions','clicks','spend','db_count','purchases','revenue'],
          (r, advId) => [tenantId, advId, r.channel, r.campaignId, r.campaignName||null, r.date, r.impressions||0, r.clicks||0, r.spend||0, r.dbCount||0, r.purchases||0, r.revenue||0]);
        log.push(`캠페인 일별 성과 ${cpmCount}건`);

        const cdmCount = await copyMetrics(json.creativeDailyMetrics, 'creative_daily_metrics',
          ['tenant_id','advertiser_id','channel','campaign_id','campaign_name','adgroup_id','adgroup_name','ad_id','ad_name','date','impressions','clicks','spend','db_count','purchases','revenue','thumbnail_url','media_type','video_url','title','body','description','cta'],
          (r, advId) => [tenantId, advId, r.channel, r.campaignId||null, r.campaignName||null, r.adgroupId||null, r.adgroupName||null, r.adId, r.adName||null, r.date, r.impressions||0, r.clicks||0, r.spend||0, r.dbCount||0, r.purchases||0, r.revenue||0, r.thumbnailUrl||null, r.mediaType||null, r.videoUrl||null, r.title||null, r.body||null, r.description||null, r.cta||null]);
        log.push(`소재 일별 성과 ${cdmCount}건`);

        const kdmCount = await copyMetrics(json.keywordDailyMetrics, 'keyword_daily_metrics',
          ['tenant_id','advertiser_id','channel','campaign_id','campaign_name','adgroup_id','adgroup_name','keyword_id','keyword','date','impressions','clicks','spend','db_count','purchases','revenue'],
          (r, advId) => [tenantId, advId, r.channel, r.campaignId||null, r.campaignName||null, r.adgroupId||null, r.adgroupName||null, r.keywordId||'', r.keyword, r.date, r.impressions||0, r.clicks||0, r.spend||0, r.dbCount||0, r.purchases||0, r.revenue||0]);
        log.push(`키워드 일별 성과 ${kdmCount}건`);

        let svCount = 0;
        for (const v of json.syncValidationLogs || []) {
          const newAdvId = advertiserIdMap.get(v.advertiserId);
          await pgPool.query(
            `INSERT INTO sync_validation_logs (tenant_id, advertiser_id, channel, date_from, date_to, source_label, source_totals, stored_totals, delta, ok)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [tenantId, newAdvId || null, v.channel, v.since || null, v.until || null, v.sourceLabel || null,
             JSON.stringify(v.source || {}), JSON.stringify(v.stored || {}), JSON.stringify(v.delta || {}), Boolean(v.ok)]
          );
          svCount++;
        }
        log.push(`동기화 검증 로그 ${svCount}건`);

        for (const p of json.blogProjects || []) {
          await pgPool.query(`INSERT INTO blog_projects (id, tenant_id, advertiser_id, data) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`,
            [p.projectId || makeId('blog'), tenantId, advertiserIdMap.get(p.advertiserId) || null, JSON.stringify(p)]);
        }
        for (const a of json.blogAssets || []) {
          await pgPool.query(`INSERT INTO blog_assets (id, tenant_id, data) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING`, [a.assetId || makeId('asset'), tenantId, JSON.stringify(a)]);
        }
        for (const st of json.blogStyles || []) {
          const newAdvId = advertiserIdMap.get(st.advertiserId);
          if (newAdvId) await pgPool.query(`INSERT INTO blog_styles (tenant_id, advertiser_id, data) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, advertiser_id) DO UPDATE SET data=EXCLUDED.data`, [tenantId, newAdvId, JSON.stringify(st)]);
        }
        for (const s of json.scheduleSlots || []) {
          await pgPool.query(`INSERT INTO schedule_slots (id, tenant_id, data) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING`, [String(s.id || makeId('slot')), tenantId, JSON.stringify(s)]);
        }
        for (const l of json.logs || []) {
          await pgPool.query(`INSERT INTO activity_logs (tenant_id, action, data) VALUES ($1,$2,$3)`, [tenantId, l.action || 'unknown', JSON.stringify(l)]);
        }
        log.push(`블로그 ${json.blogProjects?.length ?? 0}건, 일정 ${json.scheduleSlots?.length ?? 0}건, 로그 ${json.logs?.length ?? 0}건`);

        log.push('완료. 원본 JSON 파일은 그대로 남아있고, 서비스는 계속 정상 동작합니다.');
        return sendJson(res, 200, { ok: true, tenantId, log });
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : '마이그레이션에 실패했습니다.' });
      }
    }

    // 네이버 등 매체별 비밀키는 절대 브라우저로 보내지 않습니다 - accounts[].secret_key/api_key는 항상 가려서 응답합니다.
    function redactAdvertiser(adv) {
      if (!adv?.accounts) return adv;
      return { ...adv, accounts: adv.accounts.map(a => ({ ...a, secret_key: a.secret_key ? '••••••••' : undefined, api_key: a.api_key ? `${String(a.api_key).slice(0, 6)}••••` : undefined })) };
    }

    // ---- 광고주 CRUD (PostgreSQL 기반) --------------------------------------------------
    async function pgFetchAdvertisers(tenantId, whereId) {
      const res = await pgPool.query(
        `SELECT a.id, a.name, a.monthly_budget, a.brand_color, a.industry, a.website, a.phone, a.address, a.business_reg_no, a.autopost_pro_industry,
                a.onboarding_status, a.invite_email,
                (SELECT u.invite_expires_at FROM app_users u JOIN app_memberships mm ON mm.user_id = u.id
                  WHERE u.tenant_id = a.tenant_id AND u.is_advertiser_account = true AND u.status = 'invited' AND a.id = ANY(mm.advertiser_ids)
                  ORDER BY u.invited_at DESC NULLS LAST LIMIT 1) AS invite_expires_at,
                a.created_at, a.updated_at,
                COALESCE(json_agg(json_build_object(
                  'channel', m.channel, 'status', m.status, 'account_id', m.account_id, 'extra_account_ids', m.extra_account_ids,
                  'api_key', CASE WHEN m.api_key_encrypted IS NOT NULL THEN 'encrypted' ELSE NULL END,
                  'secret_key', CASE WHEN m.secret_key_encrypted IS NOT NULL THEN 'encrypted' ELSE NULL END,
                  'last_synced_at', m.last_synced_at, 'last_row_count', m.last_row_count, 'last_sync_error', m.last_sync_error
                ) ORDER BY m.channel) FILTER (WHERE m.id IS NOT NULL), '[]') as accounts
         FROM advertisers a
         LEFT JOIN media_accounts m ON m.advertiser_id = a.id
         WHERE a.tenant_id = $1 ${whereId ? 'AND a.id = $2' : ''}
         GROUP BY a.id ORDER BY a.created_at DESC`,
        whereId ? [tenantId, whereId] : [tenantId]
      );
      return res.rows.map(r => ({
        id: r.id, name: r.name, monthly_budget: Number(r.monthly_budget) || 0, brand_color: r.brand_color,
        industry: r.industry, website: r.website, phone: r.phone, address: r.address, business_reg_no: r.business_reg_no,
        autopost_pro_industry: r.autopost_pro_industry,
        onboarding_status: r.onboarding_status || ONBOARDING_ACTIVE, invite_email: r.invite_email || null, invite_expires_at: r.invite_expires_at || null,
        created_at: r.created_at, updated_at: r.updated_at, accounts: r.accounts || [],
      }));
    }

    if (req.method === 'GET' && pathname === '/api/advertisers') {
      const tenantId = await getCurrentTenantId();
      const rows = await pgFetchAdvertisers(tenantId);
      // 권한 분리: 광고주 범위가 제한된 팀원에게는 그 목록만 보여줍니다(owner/전체 접근 사용자는 그대로 전체).
      // 이전에는 인증 자체가 실패해도(비로그인 등) 그냥 전체 목록을 돌려주는 취약점이 있었습니다 -
      // 반드시 로그인된 사용자여야 합니다.
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const scoped = !requester.isOwner && requester.advertiserIds
        ? rows.filter(r => requester.advertiserIds.includes(String(r.id)))
        : rows;
      return sendJson(res, 200, scoped.map(redactAdvertiser));
    }
    if (req.method === 'POST' && pathname === '/api/advertisers') {
      // Task 2: 광고주 생성은 advertisers.manage 권한 필요
      if (denyUnlessPermitted(res, req.requester, 'advertisers.manage')) return true;
      const body = await readJson(req);
      const name = cleanText(body.name, 120);
      if (!name) return sendJson(res, 400, { error: '광고주명을 입력하세요.' });
      const tenantId = await getCurrentTenantId();
      // 저장하기 전에 확인합니다. 실패하면 광고주도 만들지 않습니다.
      try { await verifyIncomingAccounts(tenantId, null, body.accounts); }
      catch (error) {
        console.warn('[매체 연결 실패]', name, error?.message || error);
        return sendJson(res, error?.status === 400 ? 400 : 502, { error: error?.message || '계정을 확인하지 못해 연동하지 않았어요.', code: error?.code });
      }
      const advRes = await pgPool.query(
        `INSERT INTO advertisers (tenant_id, name, monthly_budget, brand_color, industry, website, phone, address, business_reg_no)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [tenantId, name, Number(body.monthly_budget ?? body.monthlyBudget ?? 0) || 0,
         cleanText(body.brand_color || body.color || '#2563eb', 30), cleanText(body.industry || '', 120),
         cleanText(body.website || '', 500), cleanText(body.phone || '', 100), cleanText(body.address || '', 300),
         cleanText(body.business_reg_no || body.businessRegNo || '', 30) || null]
      );
      const newId = advRes.rows[0].id;
      for (const acc of (Array.isArray(body.accounts) ? body.accounts : [])) {
        // Meta는 account_ids(여러 계정)를 받을 수 있습니다. 첫 번째는 account_id, 나머지는 extra_account_ids.
        const metaIds = acc.channel === 'meta' && Array.isArray(acc.account_ids) ? normalizeMetaAccountIdList(acc.account_ids) : null;
        const split = metaIds ? splitAccountIds(metaIds) : { account_id: acc.account_id || null, extra_account_ids: [] };
        await pgPool.query(
          `INSERT INTO media_accounts (tenant_id, advertiser_id, channel, status, account_id, api_key_encrypted, secret_key_encrypted, extra_account_ids)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::text[])`,
          [tenantId, newId, acc.channel, acc.status || 'connected', split.account_id, encryptSecret(acc.api_key), encryptSecret(acc.secret_key), split.extra_account_ids]
        );
      }
      const [created] = await pgFetchAdvertisers(tenantId, newId);
      return sendJson(res, 201, redactAdvertiser(created));
    }
    // ── 광고주 이메일 초대: 직원은 이메일(과 가칭)만 넣고, 광고주가 초대 링크에서 자기 정보를 채웁니다 ──
    // 입력을 마치기 전까지 광고주는 '정보 입력 대기'(onboarding_status='invited')로 목록에 보입니다.
    const advertiserInviteCompany = async (tenantId) =>
      (await pgPool.query('SELECT name FROM tenants WHERE id=$1', [tenantId]).catch(() => ({ rows: [] }))).rows[0]?.name || 'HOWTOM';
    const advertiserInviteUrl = (token) => inviteUrl(process.env.APP_PUBLIC_URL || 'https://app.howtom.co.kr', token);
    if (req.method === 'POST' && pathname === '/api/advertisers/invite') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
      const body = await readJson(req);
      const email = normalizeEmail(body.email);
      if (!email) return sendJson(res, 400, { error: '광고주 이메일을 올바르게 입력하세요.' });
      if (ADMIN_EMAIL && email === ADMIN_EMAIL.trim().toLowerCase()) return sendJson(res, 409, { error: '이 이메일은 회사 대표 계정이에요.' });
      const tenantId = await getCurrentTenantId();
      await freeRejectedSignup(tenantId, email);
      const existing = await pgPool.query('SELECT is_advertiser_account, status FROM app_users WHERE tenant_id=$1 AND lower(email)=lower($2)', [tenantId, email]);
      const prev = existing.rows[0];
      if (prev) {
        const msg = !prev.is_advertiser_account && prev.status === 'pending' ? PENDING_SIGNUP_FOR_ADVERTISER_MSG
          : !prev.is_advertiser_account ? '이 이메일은 회사 직원 계정으로 등록돼 있어요.'
          : prev.status === 'invited' ? '이미 초대한 이메일이에요. 광고주 목록에서 링크를 다시 만들어 주세요.'
          : '이미 광고주 포털 계정으로 등록된 이메일이에요.';
        return sendJson(res, 409, { error: msg });
      }
      const name = draftAdvertiserName(body.draftName, email);
      const { token, hash } = createInviteToken();
      const expiresAt = inviteExpiresAt();
      const roleId = await ensureAdvertiserRole(tenantId);
      const client = await pgPool.connect();
      let advertiserId; let userId;
      try {
        await client.query('BEGIN');
        advertiserId = (await client.query(
          `INSERT INTO advertisers (tenant_id, name, brand_color, onboarding_status, invite_email) VALUES ($1,$2,'#2563eb',$3,$4) RETURNING id`,
          [tenantId, name, ONBOARDING_INVITED, email])).rows[0].id;
        userId = (await client.query(
          `INSERT INTO app_users (tenant_id, email, password_hash, name, status, is_advertiser_account, invite_token_hash, invite_expires_at, invited_by, invited_at)
           VALUES ($1,$2,NULL,$3,'invited',true,$4,$5,$6,now()) RETURNING id`,
          [tenantId, email, name, hash, expiresAt, requester.isOwner ? 'owner' : requester.id])).rows[0].id;
        await client.query(`INSERT INTO app_memberships (tenant_id, user_id, role_ids, advertiser_ids) VALUES ($1,$2,$3,$4)`, [tenantId, userId, [roleId], [advertiserId]]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (String(error?.message || '').includes('duplicate')) return sendJson(res, 409, { error: '이미 등록된 이메일입니다.' });
        throw error;
      } finally {
        client.release();
      }
      const mail = await sendInviteEmail({ to: email, companyName: await advertiserInviteCompany(tenantId), url: advertiserInviteUrl(token), inviterName: requester.name, kind: 'advertiser' });
      if (!mail.sent && mail.reason !== 'not_configured') console.warn('[광고주 초대] 메일 발송 실패:', mail.reason, mail.detail || '');
      await addLog({ action: 'advertiser_invited', advertiserId: String(advertiserId), email, targetUserId: userId, actorId: requester.id, actorName: actorNameOf(requester), emailSent: mail.sent });
      return sendJson(res, 201, { id: userId, advertiserId, email, invitePath: invitePath(token), expiresAt, emailSent: mail.sent, emailConfigured: inviteMailConfigured(), validDays: INVITE_VALID_DAYS });
    }
    const advertiserInviteMatch = pathname.match(/^\/api\/advertisers\/([^/]+)\/(invite-link|invite)$/);
    if (advertiserInviteMatch && ((advertiserInviteMatch[2] === 'invite-link' && req.method === 'POST') || (advertiserInviteMatch[2] === 'invite' && req.method === 'DELETE'))) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const id = decodeURIComponent(advertiserInviteMatch[1]);
      if (!canAccessAdvertiser(requester, id)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
      if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
      const tenantId = await getCurrentTenantId();
      const adv = (await pgPool.query('SELECT id, name, onboarding_status, invite_email FROM advertisers WHERE id::text=$1 AND tenant_id=$2', [id, tenantId])).rows[0];
      if (!adv) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      if (adv.onboarding_status !== ONBOARDING_INVITED) return sendJson(res, 409, { error: '이미 광고주가 정보를 입력한 광고주예요.' });
      const invited = await pgPool.query(
        `SELECT u.id, u.email FROM app_users u JOIN app_memberships m ON m.user_id = u.id
          WHERE u.tenant_id=$1 AND u.is_advertiser_account=true AND u.status='invited' AND $2::uuid = ANY(m.advertiser_ids)
          ORDER BY u.invited_at DESC NULLS LAST`, [tenantId, adv.id]);
      if (advertiserInviteMatch[2] === 'invite') {
        // 초대 취소: 아직 정보를 넣지 않은 광고주와 그 초대 계정을 함께 지웁니다.
        const ids = invited.rows.map(r => r.id);
        if (ids.length) await pgPool.query('DELETE FROM app_users WHERE tenant_id=$1 AND id = ANY($2::uuid[]) AND status=\'invited\'', [tenantId, ids]);
        await pgPool.query('DELETE FROM advertisers WHERE id=$1 AND tenant_id=$2 AND onboarding_status=$3', [adv.id, tenantId, ONBOARDING_INVITED]);
        await addLog({ action: 'advertiser_invite_cancelled', advertiserId: String(adv.id), advertiserName: adv.name, email: adv.invite_email || invited.rows[0]?.email || '', actorId: requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, { ok: true });
      }
      const target = invited.rows[0];
      if (!target) return sendJson(res, 409, { error: '이 광고주의 초대 계정이 없어요. 초대를 취소하고 다시 초대해 주세요.' });
      const { token, hash } = createInviteToken();
      const expiresAt = inviteExpiresAt();
      await pgPool.query(`UPDATE app_users SET invite_token_hash=$2, invite_expires_at=$3, invited_at=now(), updated_at=now() WHERE id=$1`, [target.id, hash, expiresAt]);
      const body = await readJson(req).catch(() => ({}));
      let emailSent = false;
      if (body.sendEmail) {
        const mail = await sendInviteEmail({ to: target.email, companyName: await advertiserInviteCompany(tenantId), url: advertiserInviteUrl(token), inviterName: requester.name, kind: 'advertiser' });
        emailSent = mail.sent;
      }
      await addLog({ action: 'advertiser_invite_reissued', advertiserId: String(adv.id), email: target.email, targetUserId: target.id, actorId: requester.id, actorName: actorNameOf(requester), emailSent });
      return sendJson(res, 200, { id: target.id, advertiserId: adv.id, email: target.email, invitePath: invitePath(token), expiresAt, emailSent, emailConfigured: inviteMailConfigured(), validDays: INVITE_VALID_DAYS });
    }
    const advertiserMatch = pathname.match(/^\/api\/advertisers\/([^/]+)$/);
    if (advertiserMatch && (req.method === 'PUT' || req.method === 'PATCH')) {
      const id = decodeURIComponent(advertiserMatch[1]); const body = await readJson(req);
      const tenantId = await getCurrentTenantId();
      const [existing] = await pgFetchAdvertisers(tenantId, id);
      if (!existing) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canAccessAdvertiser(requester, id)) return sendJson(res, 403, { error: '이 광고주를 수정할 권한이 없습니다.' });
      // Task 2: 광고주 수정도 advertisers.manage 권한 필요
      if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;

      // 매체에 접속이 안 되는 계정은 '연결됨'으로 저장하지 않습니다. 다른 정보도 반만 저장되지 않게 맨 먼저 확인합니다.
      try { await verifyIncomingAccounts(tenantId, id, body.accounts); }
      catch (error) {
        console.warn('[매체 연결 실패]', existing.name, error?.message || error);
        return sendJson(res, error?.status === 400 ? 400 : 502, { error: error?.message || '계정을 확인하지 못해 연동하지 않았어요.', code: error?.code });
      }

      const fields = ['name','monthly_budget','brand_color','industry','website','phone','address','business_reg_no','autopost_pro_industry'];
      const updates = {};
      for (const f of fields) {
        const camelKey = f === 'monthly_budget' ? 'monthlyBudget' : f === 'brand_color' ? 'color' : f === 'business_reg_no' ? 'businessRegNo' : f === 'autopost_pro_industry' ? 'autopostProIndustry' : f;
        if (body[f] !== undefined) updates[f] = body[f];
        else if (body[camelKey] !== undefined) updates[f] = body[camelKey];
      }
      if (Object.keys(updates).length) {
        const setClauses = Object.keys(updates).map((k, i) => `${k} = $${i + 3}`).join(', ');
        await pgPool.query(`UPDATE advertisers SET ${setClauses}, updated_at = now() WHERE id = $1 AND tenant_id = $2`,
          [id, tenantId, ...Object.values(updates)]);
      } else {
        await pgPool.query(`UPDATE advertisers SET updated_at = now() WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
      }

      const connectEvents = [];
      if (Array.isArray(body.accounts)) {
        for (const incoming of body.accounts) {
          if (incoming._remove) {
            const del = await pgPool.query(`DELETE FROM media_accounts WHERE advertiser_id=$1 AND channel=$2 RETURNING id`, [id, incoming.channel]);
            if (del.rowCount) connectEvents.push({ channel: incoming.channel, type: 'disconnect' });
            continue;
          }
          // Meta 여러 계정: account_ids가 오면 그 목록이 연결 계정 전체가 됩니다(추가·삭제 모두 이 목록으로).
          // 목록이 비면 연결 해제와 같습니다. account_ids가 없으면(예전 화면의 단일 저장) 추가 계정은 그대로 둡니다.
          const metaIds = incoming.channel === 'meta' && Array.isArray(incoming.account_ids) ? normalizeMetaAccountIdList(incoming.account_ids) : null;
          if (metaIds && !metaIds.length) {
            const del = await pgPool.query(`DELETE FROM media_accounts WHERE advertiser_id=$1 AND channel=$2 RETURNING id`, [id, incoming.channel]);
            if (del.rowCount) connectEvents.push({ channel: incoming.channel, type: 'disconnect' });
            continue;
          }
          const split = metaIds ? splitAccountIds(metaIds) : { account_id: incoming.account_id || null, extra_account_ids: null };
          const existingAcc = await pgPool.query(`SELECT status FROM media_accounts WHERE advertiser_id=$1 AND channel=$2`, [id, incoming.channel]);
          const wasConnected = existingAcc.rows[0]?.status === 'connected';
          // api_key/secret_key가 이번 요청에 없으면(예: 다른 화면의 부분 저장) 기존 암호화 값을 그대로 유지합니다.
          await pgPool.query(
            `INSERT INTO media_accounts (tenant_id, advertiser_id, channel, status, account_id, api_key_encrypted, secret_key_encrypted, extra_account_ids)
             VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::text[], '{}'))
             ON CONFLICT (advertiser_id, channel) DO UPDATE SET
               status = EXCLUDED.status,
               account_id = COALESCE(EXCLUDED.account_id, media_accounts.account_id),
               api_key_encrypted = COALESCE(EXCLUDED.api_key_encrypted, media_accounts.api_key_encrypted),
               secret_key_encrypted = COALESCE(EXCLUDED.secret_key_encrypted, media_accounts.secret_key_encrypted),
               extra_account_ids = COALESCE($8::text[], media_accounts.extra_account_ids),
               -- 키를 새로 넣었으면 방금 확인을 통과한 것이므로, 예전 키로 남은 오류는 지웁니다.
               last_sync_error = CASE WHEN EXCLUDED.api_key_encrypted IS NOT NULL THEN NULL ELSE media_accounts.last_sync_error END`,
            [tenantId, id, incoming.channel, incoming.status || 'connected', split.account_id,
             incoming.api_key ? encryptSecret(incoming.api_key) : null, incoming.secret_key ? encryptSecret(incoming.secret_key) : null,
             split.extra_account_ids]
          );
          if (incoming.status === 'connected' && !wasConnected) connectEvents.push({ channel: incoming.channel, type: 'connect' });
        }
      }
      for (const ev of connectEvents) {
        try {
          await addLog({ action: ev.type === 'connect' ? 'channel_connected' : 'channel_disconnected', advertiserId: id, advertiserName: existing.name, channel: ev.channel });
        } catch (err) {
          console.error('[매체 연결 기록 실패]', ev.channel, ev.type, err?.message || err);
        }
      }
      if (connectEvents.length) console.log(`[매체 연결] ${existing.name} - ${connectEvents.map(e => `${e.channel}:${e.type}`).join(', ')}`);
      const [updated] = await pgFetchAdvertisers(tenantId, id);
      return sendJson(res, 200, redactAdvertiser(updated));
    }
    if (advertiserMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(advertiserMatch[1]);
      const tenantId = await getCurrentTenantId();
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canAccessAdvertiser(requester, id)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
      if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
      // 아직 수락 안 한 광고주 초대 계정(이 광고주만 보는 계정)은 같이 지웁니다. 이미 쓰고 있는 포털 계정은 그대로 둡니다.
      await pgPool.query(
        `DELETE FROM app_users u USING app_memberships m
          WHERE m.user_id = u.id AND u.tenant_id = $2 AND u.is_advertiser_account = true AND u.status = 'invited' AND m.advertiser_ids = ARRAY[$1::uuid]`,
        [id, tenantId]).catch(error => console.warn('[광고주 삭제] 초대 계정 정리 실패:', error?.message || error));
      // ON DELETE CASCADE로 media_accounts/daily_metrics/campaign_daily_metrics/creative_daily_metrics/
      // keyword_daily_metrics/blog_projects까지 함께 삭제됩니다.
      await pgPool.query(`DELETE FROM advertisers WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/logs') {
      const tenantId = await getCurrentTenantId();
      // 연차·지출요청·퇴근 기록은 인사 담당만 모두 보고, 다른 직원은 자기가 한 것만 봅니다.
      const logs = visibleHrLogs((await pgReadDb(tenantId, { tables: ['logs'] })).logs, { canManage: canManageHr(req.requester, hasPermission), userId: req.requester?.id });
      // 광고주 범위가 정해진 계정은 자기 광고주에 대한 기록만 봅니다(로그인 기록 등 광고주 없는 기록은 제외).
      const scope = aiActionAdvertiserScope(req.requester);
      return sendJson(res, 200, scope === null ? logs : logs.filter(l => l.advertiserId && inAdvertiserScope(scope, l.advertiserId)));
    }
    // ── 설정 > 내 정보·보안 > 접속 보안 기록: 종류별로 한 쪽(20줄)씩 최신순, 더 보기 커서(before = 마지막 id) ──
    if (req.method === 'GET' && pathname === '/api/security-logs') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const q = new URL(req.url, 'http://x').searchParams;
      const kind = normalizeSecurityLogKind(q.get('kind'));
      if (!kind) return sendJson(res, 400, { error: '기록 종류(kind)가 올바르지 않습니다.' });
      const result = normalizeSecurityLogResult(q.get('result'));
      // 광고주 범위가 정해진 계정은 자기 광고주 기록만 봅니다(로그인 기록처럼 광고주가 없는 기록은 빠짐).
      // 관리 변경 기록에는 내부 팀원 이름이 들어 있어 광고주 포털 계정에는 보여주지 않습니다.
      const scope = aiActionAdvertiserScope(requester);
      if (kind === 'admin' && requester.isAdvertiserAccount) return sendJson(res, 200, { items: [], nextBefore: null, total: 0 });
      const tenantId = await getCurrentTenantId();
      // 연차·지출요청·퇴근 기록은 인사 담당만 모두 보고, 다른 직원은 자기가 한 것만 봅니다.
      const ownOnly = kind === 'admin' && !canManageHr(requester, hasPermission) ? { actions: HR_HISTORY_ACTIONS, actorId: requester.id } : null;
      const query = buildSecurityLogQuery({ tenantId, kind, result, scope, ownOnly, beforeId: parseBeforeId(q.get('before')), limit: SECURITY_LOG_PAGE_SIZE + 1 });
      const [pageRes, countRes] = await Promise.all([
        pgPool.query(query.text, query.values),
        q.get('before') ? Promise.resolve(null) : pgPool.query(query.countText, query.countValues),
      ]);
      const rows = pageRes.rows.slice(0, SECURITY_LOG_PAGE_SIZE);
      const { userIds, advertiserIds } = idsInSecurityLogs(rows);
      // 캠페인 변경 기록: 대상 이름을 찾고, 처리자가 안 남은 이전 기록은 예약 실행 기록과 맞춰 봅니다.
      const targetNames = {};
      let inferred = {};
      const { targets, legacy } = campaignLogsNeedingNames(rows);
      if (targets.length) {
        const ids = [...new Set(targets.map(t => t.targetId))];
        const [entities, campaigns] = await Promise.all([
          pgPool.query('SELECT channel, entity_id, entity_name FROM ad_entity_status WHERE tenant_id = $1 AND entity_id = ANY($2::text[]) AND entity_name IS NOT NULL', [tenantId, ids]).catch(() => ({ rows: [] })),
          pgPool.query(`SELECT DISTINCT ON (channel, campaign_id) channel, campaign_id, campaign_name FROM campaign_daily_metrics
                        WHERE tenant_id = $1 AND campaign_id = ANY($2::text[]) AND campaign_name IS NOT NULL ORDER BY channel, campaign_id, date DESC`, [tenantId, ids]).catch(() => ({ rows: [] })),
        ]);
        for (const row of campaigns.rows) targetNames[targetKey(row.channel, row.campaign_id)] = row.campaign_name;
        for (const row of entities.rows) targetNames[targetKey(row.channel, row.entity_id)] = row.entity_name;
      }
      if (legacy.length) {
        const times = legacy.map(r => new Date(r.createdAt ?? r.created_at).getTime()).filter(Number.isFinite);
        const runs = await pgPool.query(
          `SELECT r.started_at, ru.name AS rule_name, COALESCE(ru.config->>'targetId', ru.config->>'campaignId') AS target_id, ru.config->'createdBy'->>'userId' AS owner_id
             FROM automation_runs r JOIN automation_rules ru ON ru.id = r.rule_id
            WHERE r.tenant_id = $1 AND r.rule_type = 'campaign' AND r.trigger = 'scheduled' AND r.started_at BETWEEN $2 AND $3`,
          [tenantId, new Date(Math.min(...times) - 10 * 60_000).toISOString(), new Date(Math.max(...times) + 60_000).toISOString()]
        ).catch(() => ({ rows: [] }));
        inferred = inferScheduledLogs(legacy, runs.rows.map(r => ({ startedAt: r.started_at, ruleName: r.rule_name, targetId: r.target_id, ownerId: r.owner_id })));
        for (const v of Object.values(inferred)) if (v.ownerId && /^[0-9a-f-]{36}$/i.test(v.ownerId) && !userIds.includes(v.ownerId)) userIds.push(v.ownerId);
      }
      const names = { owner: ADMIN_USER.name || '대표 계정' };
      const advertiserNames = {};
      if (userIds.length) {
        const u = await pgPool.query('SELECT id::text AS id, name, email FROM app_users WHERE tenant_id = $1 AND id::text = ANY($2::text[])', [tenantId, userIds]);
        for (const row of u.rows) names[row.id] = row.name || row.email || '';
      }
      if (advertiserIds.length) {
        const a = await pgPool.query('SELECT id::text AS id, name FROM advertisers WHERE tenant_id = $1 AND id::text = ANY($2::text[])', [tenantId, advertiserIds]);
        for (const row of a.rows) advertiserNames[row.id] = row.name || '';
      }
      const items = rows.map(row => describeSecurityLog(row, { names, advertiserNames, targetNames, inferred }));
      return sendJson(res, 200, {
        items,
        nextBefore: pageRes.rows.length > SECURITY_LOG_PAGE_SIZE ? items[items.length - 1].id : null,
        total: countRes ? countRes.rows[0]?.total ?? null : null,
      });
    }

    // ---- 성과 분석 > 소재 분석: 소재별 자사몰 주문·매출(GA4 utm_content = 매체 소재 ID) ----
    if (pathname === '/api/store-attribution' || pathname === '/api/store-attribution/ga4') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const canEdit = canEditReportSheets(requester);
      const sa = googleServiceAccount();
      if (req.method === 'GET' && pathname === '/api/store-attribution') {
        const qs = new URL(req.url, 'http://x').searchParams;
        const today = kstToday();
        const from = cleanText(qs.get('from') || today, 10);
        const to = cleanText(qs.get('to') || today, 10);
        const range = storeAttributionRange(from, to, today);
        const list = (await pgPool.query(
          `SELECT a.id::text AS id, a.name, g.id AS link_id, g.advertiser_id AS link_advertiser_id, g.property_id, g.daily_revenue, g.creative_revenue,
                  g.creative_synced_at, g.creative_error
             FROM advertisers a LEFT JOIN advertiser_ga4_links g ON g.advertiser_id = a.id AND g.tenant_id = a.tenant_id
            WHERE a.tenant_id=$1 ORDER BY a.name`, [tenantId])).rows.filter(a => canAccessAdvertiser(requester, a.id));
        const advertisers = [];
        const rows = [];
        for (const a of list) {
          let link = a.link_id ? { id: a.link_id, advertiser_id: a.link_advertiser_id, property_id: a.property_id, daily_revenue: a.daily_revenue, creative_revenue: a.creative_revenue, creative_synced_at: a.creative_synced_at, creative_error: a.creative_error } : null;
          let syncError = null;
          if (link && link.creative_revenue !== false && range) {
            const synced = await syncGa4Creatives(tenantId, link, range.from, range.to, { force: canEdit && qs.get('refresh') === '1' });
            if (synced.error) syncError = synced.error;
            if (synced.ok) link = { ...link, creative_synced_at: new Date().toISOString(), creative_error: null };
          }
          const view = ga4CreativeLinkView(link, syncError);
          advertisers.push({ id: a.id, name: a.name, ga4: view });
          if (!view || !range) continue;
          const stored = (await pgPool.query(
            `SELECT source, medium, content, sessions::float8 AS sessions, purchases::float8 AS purchases, revenue::float8 AS revenue
               FROM ga4_creative_daily WHERE tenant_id=$1 AND advertiser_id=$2 AND property_id=$3 AND date BETWEEN $4::date AND $5::date`,
            [tenantId, a.id, link.property_id, range.from, range.to])).rows;
          for (const r of aggregateByContent(stored)) rows.push({ advertiserId: a.id, advertiserName: a.name, adId: r.content, sessions: r.sessions, purchases: r.purchases, revenue: r.revenue, sources: r.sources });
        }
        return sendJson(res, 200, { from: range?.from || from, to: range?.to || to, canEdit, configured: Boolean(sa), serviceAccountEmail: canEdit ? (sa?.clientEmail || '') : '', note: STORE_ATTRIBUTION_NOTE, advertisers, rows });
      }
      // GA4 연결(소재별 매출용). 시트 데일리 보고에서 연결한 GA4와 같은 연결을 함께 씁니다.
      if (pathname === '/api/store-attribution/ga4') {
        if (!canEdit) return sendJson(res, 403, { error: 'GA4 연결은 보고서 권한이 있는 팀원만 바꿀 수 있어요.' });
        const body = req.method === 'DELETE' ? {} : await readJson(req);
        const advertiserId = cleanText(new URL(req.url, 'http://x').searchParams.get('advertiserId') || body?.advertiserId || '', 60);
        if (!/^[0-9a-f-]{36}$/i.test(advertiserId)) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
        const adv = (await pgPool.query('SELECT id, name FROM advertisers WHERE id=$1 AND tenant_id=$2', [advertiserId, tenantId])).rows[0];
        if (!adv) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
        const actorName = requester.name || requester.email || '';
        if (req.method === 'DELETE') {
          // 시트 데일리 보고·KPI에서도 쓰는 연결이면 소재 분석 쪽만 끕니다.
          await pgPool.query('UPDATE advertiser_ga4_links SET creative_revenue=false, updated_at=now() WHERE tenant_id=$1 AND advertiser_id=$2 AND daily_revenue', [tenantId, advertiserId]);
          await pgPool.query('DELETE FROM advertiser_ga4_links WHERE tenant_id=$1 AND advertiser_id=$2 AND NOT daily_revenue', [tenantId, advertiserId]);
          forgetGa4Caches(advertiserId);
          await addLog({ action: 'store_attribution_ga4', advertiserId, advertiserName: adv.name, connected: false, by: actorName });
          return sendJson(res, 200, { ok: true });
        }
        if (req.method !== 'PUT') return sendJson(res, 405, { error: '지원하지 않는 요청이에요.' });
        if (!sa) return sendJson(res, 400, { error: '서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 아직 설정되지 않았어요.' });
        const raw = String(body?.propertyId || '').trim();
        const propertyId = normalizeGa4PropertyId(raw);
        if (!propertyId) {
          return sendJson(res, 400, { error: /^G-/i.test(raw) ? 'G-로 시작하는 건 측정 ID예요. GA4 관리 > 속성 설정의 숫자 속성 ID를 넣어 주세요.' : 'GA4 속성 ID(숫자)를 확인해 주세요.' });
        }
        const today = kstToday();
        try { await ga4CreativeReport(propertyId, today, today); }
        catch (error) { return sendJson(res, 400, { error: error?.message || 'GA4 속성을 읽지 못했어요.' }); }
        // 새로 만들면 소재 분석 전용(시트·KPI 자사몰 매출은 그대로)이고, 이미 있으면 소재 분석에도 쓰도록 켭니다.
        await pgPool.query(
          `INSERT INTO advertiser_ga4_links (tenant_id, advertiser_id, property_id, created_by, daily_revenue, creative_revenue)
           VALUES ($1,$2,$3,$4,false,true)
           ON CONFLICT (advertiser_id) DO UPDATE SET property_id=EXCLUDED.property_id, creative_revenue=true, creative_error=NULL,
             creative_synced_at=NULL,
             last_synced_at=CASE WHEN advertiser_ga4_links.property_id=EXCLUDED.property_id THEN advertiser_ga4_links.last_synced_at ELSE NULL END,
             updated_at=now()`,
          [tenantId, advertiserId, propertyId, actorName]
        );
        forgetGa4Caches(advertiserId);
        await addLog({ action: 'store_attribution_ga4', advertiserId, advertiserName: adv.name, connected: true, propertyId, by: actorName });
        return sendJson(res, 200, { ok: true, propertyId });
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }

    // ---- 광고 관리 > KPI·예산: 광고주별 KPI 매출 기준(매체 전환 매출 / 자사몰 매출) ----
    if (pathname === '/api/kpi/revenue-basis') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      if (req.method === 'GET') {
        const qs = new URL(req.url, 'http://x').searchParams;
        const today = kstToday();
        const defaultFrom = new Date(Date.parse(`${today}T00:00:00Z`) - 89 * 86400000).toISOString().slice(0, 10);
        const from = cleanText(qs.get('from') || defaultFrom, 10);
        const to = cleanText(qs.get('to') || today, 10);
        if (!monthsBetween(from, to)) return sendJson(res, 400, { error: '기간은 92일 이내로 골라 주세요.' });
        const list = (await pgPool.query('SELECT id::text AS id, name, kpi_revenue_basis FROM advertisers WHERE tenant_id=$1 ORDER BY name', [tenantId])).rows
          .filter(a => canAccessAdvertiser(requester, a.id));
        const advertisers = [];
        for (const a of list) {
          const basis = normalizeRevenueBasis(a.kpi_revenue_basis);
          const item = { id: a.id, name: a.name, basis, basisLabel: KPI_REVENUE_BASIS_LABEL[basis] };
          if (basis === 'store') item.storeRevenue = await storeRevenueFor(tenantId, a.id, from, to);
          advertisers.push(item);
        }
        return sendJson(res, 200, { from, to, canEdit: canEditKpiRevenueBasis(requester), advertisers });
      }
      if (req.method === 'PUT') {
        if (!canEditKpiRevenueBasis(requester)) return sendJson(res, 403, { error: 'KPI 매출 기준은 광고주 관리 권한이 있는 팀원만 바꿀 수 있어요.' });
        const body = await readJson(req);
        const advertiserId = cleanText(body?.advertiserId || '', 60);
        if (!/^[0-9a-f-]{36}$/i.test(advertiserId)) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
        const raw = String(body?.basis ?? '');
        if (raw !== 'media' && raw !== 'store') return sendJson(res, 400, { error: 'KPI 매출 기준이 올바르지 않아요.' });
        const r = await pgPool.query('UPDATE advertisers SET kpi_revenue_basis=$3 WHERE id=$1 AND tenant_id=$2 RETURNING id::text AS id, name', [advertiserId, tenantId, raw]);
        if (!r.rows[0]) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
        clearStoreRevenueCache(advertiserId);
        await addLog({ action: 'kpi_revenue_basis', advertiserId, advertiserName: r.rows[0].name, basis: raw, by: requester.name || requester.email || '' });
        return sendJson(res, 200, { ok: true, id: advertiserId, basis: raw, basisLabel: KPI_REVENUE_BASIS_LABEL[raw] });
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }

    // ---- 보고서 센터 > 시트 데일리 보고: 유니버스 데이터 + 마케터 수정값 → 광고주 보고 시트 ----
    if (pathname.startsWith('/api/report-sheets/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canViewReportSheets(requester)) return sendJson(res, 403, { error: '시트 데일리 보고는 보고서 권한이 있는 팀원만 쓸 수 있어요.' });
      const tenantId = await getCurrentTenantId();
      const qs = new URL(req.url, 'http://x').searchParams;
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readJson(req);
      const advertiserId = cleanText(qs.get('advertiserId') || body?.advertiserId || '', 60);
      if (!/^[0-9a-f-]{36}$/i.test(advertiserId)) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
      if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
      const adv = (await pgPool.query('SELECT id, name FROM advertisers WHERE id=$1 AND tenant_id=$2', [advertiserId, tenantId])).rows[0];
      if (!adv) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      const canEdit = canEditReportSheets(requester);
      const sa = googleServiceAccount();
      const month = cleanText(qs.get('month') || body?.month || '', 7);
      const actorName = requester.name || requester.email || '';

      // 표: 시트 항목 × 날짜, 칸마다 유니버스 자동값·수정값·지금 시트 값
      if (req.method === 'GET' && pathname === '/api/report-sheets/grid') {
        if (!isMonth(month)) return sendJson(res, 400, { error: '월을 골라 주세요.' });
        const state = await buildReportSheetState(tenantId, advertiserId, month, { forceGa4: canEdit && qs.get('refreshGa4') === '1' });
        return sendJson(res, 200, {
          advertiser: { id: adv.id, name: adv.name }, month, canEdit, configured: Boolean(sa), serviceAccountEmail: canEdit ? (sa?.clientEmail || '') : '',
          link: state.link, ga4: state.ga4, tabName: state.tabName, sheetError: state.sheetError, sources: REPORT_SHEET_SOURCES.map(({ key, label }) => ({ key, label })),
          dates: state.grid.dates, rows: state.grid.rows.map(r => ({ label: r.label, key: r.key, source: r.source, formulaRow: r.formulaRow, inSheet: r.sheetRow !== null, cells: r.cells })),
          edits: state.edits,
        });
      }
      if (!canEdit) return sendJson(res, 403, { error: '값 수정과 시트 반영은 보고서 생성 권한이 있는 팀원만 할 수 있어요.' });
      // 값·연결이 바뀌면 KPI 자사몰 매출도 다음 조회 때 새로 읽습니다.
      clearStoreRevenueCache(advertiserId);

      // 시트 연결(광고주당 하나)
      if (pathname === '/api/report-sheets/link') {
        if (req.method === 'DELETE') {
          await pgPool.query('DELETE FROM report_sheet_links WHERE tenant_id=$1 AND advertiser_id=$2', [tenantId, advertiserId]);
          return sendJson(res, 200, { ok: true });
        }
        if (req.method !== 'PUT') return sendJson(res, 405, { error: '지원하지 않는 요청이에요.' });
        if (!sa) return sendJson(res, 400, { error: '서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 아직 설정되지 않았어요.' });
        const spreadsheetId = parseSpreadsheetId(body?.sheetUrl);
        if (!spreadsheetId) return sendJson(res, 400, { error: '구글 시트 주소를 확인해 주세요.' });
        const tabPattern = normalizeTabPattern(body?.tabPattern || DEFAULT_TAB_PATTERN);
        // 광고주 자료가 섞이지 않게 한 시트는 한 광고주만 씁니다.
        const other = await pgPool.query('SELECT 1 FROM report_sheet_links WHERE spreadsheet_id=$1 AND advertiser_id<>$2 LIMIT 1', [spreadsheetId, advertiserId]);
        if (other.rows.length) return sendJson(res, 409, { error: '이 시트는 다른 광고주 보고에 연결돼 있어요. 광고주마다 다른 시트를 써 주세요.' });
        let info;
        try { info = await sheetInfo(spreadsheetId); }
        catch (error) { return sendJson(res, 400, { error: error?.message || '시트를 열지 못했어요.' }); }
        await pgPool.query(
          `INSERT INTO report_sheet_links (tenant_id, advertiser_id, spreadsheet_id, spreadsheet_title, tab_pattern, created_by)
           VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (advertiser_id) DO UPDATE SET spreadsheet_id=EXCLUDED.spreadsheet_id, spreadsheet_title=EXCLUDED.spreadsheet_title,
             tab_pattern=EXCLUDED.tab_pattern, last_error=NULL, updated_at=now()`,
          [tenantId, advertiserId, spreadsheetId, info.title.slice(0, 200), tabPattern, actorName]
        );
        return sendJson(res, 200, { ok: true, spreadsheetTitle: info.title, tabs: info.tabs.slice(0, 50) });
      }

      // 자사몰 매출용 GA4 속성 연결(광고주당 하나). 연결할 때 하루치를 읽어 권한을 확인합니다.
      if (pathname === '/api/report-sheets/ga4') {
        if (req.method === 'DELETE') {
          // 소재 분석에서도 쓰는 연결이면 시트·KPI 쪽만 끄고 연결은 남깁니다.
          await pgPool.query('UPDATE advertiser_ga4_links SET daily_revenue=false, updated_at=now() WHERE tenant_id=$1 AND advertiser_id=$2 AND creative_revenue', [tenantId, advertiserId]);
          await pgPool.query('DELETE FROM advertiser_ga4_links WHERE tenant_id=$1 AND advertiser_id=$2 AND NOT creative_revenue', [tenantId, advertiserId]);
          forgetGa4Caches(advertiserId);
          return sendJson(res, 200, { ok: true });
        }
        if (req.method !== 'PUT') return sendJson(res, 405, { error: '지원하지 않는 요청이에요.' });
        if (!sa) return sendJson(res, 400, { error: '서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 아직 설정되지 않았어요.' });
        const raw = String(body?.propertyId || '').trim();
        const propertyId = normalizeGa4PropertyId(raw);
        if (!propertyId) {
          return sendJson(res, 400, { error: /^G-/i.test(raw) ? 'G-로 시작하는 건 측정 ID예요. GA4 관리 > 속성 설정의 숫자 속성 ID를 넣어 주세요.' : 'GA4 속성 ID(숫자)를 확인해 주세요.' });
        }
        const today = kstToday();
        try { await ga4DailyRevenue(propertyId, today, today); }
        catch (error) { return sendJson(res, 400, { error: error?.message || 'GA4 속성을 읽지 못했어요.' }); }
        await pgPool.query(
          `INSERT INTO advertiser_ga4_links (tenant_id, advertiser_id, property_id, created_by, daily_revenue)
           VALUES ($1,$2,$3,$4,true)
           ON CONFLICT (advertiser_id) DO UPDATE SET property_id=EXCLUDED.property_id, daily_revenue=true, last_error=NULL, last_synced_at=NULL, updated_at=now()`,
          [tenantId, advertiserId, propertyId, actorName]
        );
        forgetGa4Caches(advertiserId);
        return sendJson(res, 200, { ok: true, propertyId });
      }

      // 항목(시트 한 줄)을 유니버스의 어떤 값으로 채울지
      if (req.method === 'PUT' && pathname === '/api/report-sheets/row-source') {
        const rowKey = normalizeLabel(body?.label);
        const source = String(body?.source || '');
        if (!rowKey || !isSourceKey(source)) return sendJson(res, 400, { error: '항목과 값을 확인해 주세요.' });
        const r = await pgPool.query(
          `UPDATE report_sheet_links SET row_map = row_map || jsonb_build_object($3::text, $4::text), updated_at=now()
            WHERE tenant_id=$1 AND advertiser_id=$2 RETURNING id`,
          [tenantId, advertiserId, rowKey, source]
        );
        if (!r.rows.length) return sendJson(res, 400, { error: '먼저 보고 시트를 연결해 주세요.' });
        return sendJson(res, 200, { ok: true });
      }

      // 마케터 수정값 저장·지우기(value가 비어 있으면 지우고 자동값으로 돌아갑니다)
      if (req.method === 'PUT' && pathname === '/api/report-sheets/edits') {
        const items = Array.isArray(body?.items) ? body.items.slice(0, 500) : [body];
        let saved = 0;
        for (const it of items) {
          const rowKey = normalizeLabel(it?.label);
          const date = String(it?.date || '');
          if (!rowKey || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) continue;
          const value = normalizeEditValue(it?.value);
          if (value === null) {
            await pgPool.query('DELETE FROM report_daily_edits WHERE tenant_id=$1 AND advertiser_id=$2 AND date=$3 AND row_key=$4', [tenantId, advertiserId, date, rowKey]);
          } else {
            await pgPool.query(
              `INSERT INTO report_daily_edits (tenant_id, advertiser_id, date, row_key, row_label, value, edited_by, edited_by_name)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
               ON CONFLICT (advertiser_id, date, row_key) DO UPDATE SET value=EXCLUDED.value, row_label=EXCLUDED.row_label,
                 edited_by=EXCLUDED.edited_by, edited_by_name=EXCLUDED.edited_by_name, edited_at=now()`,
              [tenantId, advertiserId, date, rowKey, cleanText(it?.label, 120), value, String(requester.id || ''), actorName]
            );
          }
          saved++;
        }
        return sendJson(res, 200, { ok: true, saved });
      }

      // 시트에 반영. dryRun이면 바뀔 칸만 돌려주고 쓰지 않습니다.
      if (req.method === 'POST' && pathname === '/api/report-sheets/push') {
        if (!isMonth(month)) return sendJson(res, 400, { error: '월을 골라 주세요.' });
        if (!sa) return sendJson(res, 400, { error: '서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 아직 설정되지 않았어요.' });
        const from = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.from || '')) ? body.from : `${month}-01`;
        const to = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.to || '')) ? body.to : `${month}-31`;
        const state = await buildReportSheetState(tenantId, advertiserId, month);
        if (!state.linkRow) return sendJson(res, 400, { error: '먼저 보고 시트를 연결해 주세요.' });
        if (state.sheetError || !state.layout) return sendJson(res, 400, { error: state.sheetError || '시트 구조를 읽지 못했어요.' });
        const writes = planSheetWrites(state.grid, state.layout, state.tabName, { from, to });
        if (body?.dryRun !== false) return sendJson(res, 200, { dryRun: true, tabName: state.tabName, changes: writes });
        // 업무 > 보고 체크: 시트로 보내면(바꿀 칸이 없어 이미 최신이어도) 오늘(한국 날짜) 이 광고주 칸을 자동 체크합니다.
        // 실패해도 시트 보고는 그대로 성공입니다.
        const tickReportCheck = async () => {
          try {
            await ensureReportCheckTables();
            await markReportChecked(pgPool, { tenantId, advertiserId, date: kstDate(), source: 'sheet', checkedBy: actorName, includeAdvertiser: true });
            return true;
          } catch (error) {
            console.warn('[보고 체크] 시트 보고 자동 체크 실패:', error?.message || error);
            return false;
          }
        };
        if (!writes.length) return sendJson(res, 200, { dryRun: false, written: 0, tabName: state.tabName, changes: [], reportChecked: await tickReportCheck() });
        try {
          await sheetsApi('POST', `${encodeURIComponent(state.linkRow.spreadsheet_id)}/values:batchUpdate`, {
            valueInputOption: 'RAW',
            data: writes.map(w => ({ range: w.range, values: [[w.after]] })),
          });
        } catch (error) {
          const message = error?.message || '시트에 쓰지 못했어요.';
          await pgPool.query('UPDATE report_sheet_links SET last_error=$2, updated_at=now() WHERE id=$1', [state.linkRow.id, message.slice(0, 500)]);
          return sendJson(res, 502, { error: message });
        }
        await pgPool.query(
          'UPDATE report_sheet_links SET last_pushed_at=now(), last_pushed_by=$2, last_push_count=$3, last_error=NULL, updated_at=now() WHERE id=$1',
          [state.linkRow.id, actorName, writes.length]
        );
        await addLog({ action: REPORT_SHEET_PUSH_ACTION, advertiserId, advertiserName: adv.name, actor: actorName, month, tabName: state.tabName, from, to, cellCount: writes.length });
        return sendJson(res, 200, { dryRun: false, written: writes.length, tabName: state.tabName, changes: writes, reportChecked: await tickReportCheck() });
      }
      return sendJson(res, 404, { error: '찾을 수 없습니다.' });
    }

    // ---- 메타 잠재고객(리드) 양식 응답: 광고 운영 > DB 데이터 > 메타 잠재고객 ----
    if (pathname.startsWith('/api/meta-leads/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const qs = new URL(req.url, 'http://x').searchParams;

      // 서버 토큰의 리드 권한 확인(전체 광고주를 보는 팀원·관리자에게만 자세히 보여줍니다)
      if (req.method === 'GET' && pathname === '/api/meta-leads/status') {
        if (!metaConfigured()) return sendJson(res, 200, { configured: false, checked: false, required: META_LEAD_PERMISSIONS, missing: META_LEAD_PERMISSIONS });
        if (aiActionAdvertiserScope(requester) !== null) return sendJson(res, 200, { configured: true, checked: false });
        try {
          const perms = await metaGraphGet('/me/permissions', {});
          return sendJson(res, 200, { configured: true, checked: true, required: META_LEAD_PERMISSIONS, missing: missingLeadPermissions(perms) });
        } catch (error) {
          return sendJson(res, 200, { configured: true, checked: false, required: META_LEAD_PERMISSIONS, error: error?.message || '권한을 확인하지 못했습니다.' });
        }
      }

      const advertiserId = cleanText(qs.get('advertiserId') || '', 120);
      const denied = await metaLeadsAccessDenied(requester, advertiserId);
      if (denied) return sendJson(res, denied.status, { error: denied.error });
      if (!metaConfigured()) return sendJson(res, 400, { error: '서버에 Meta 토큰(META_ACCESS_TOKEN)이 설정되지 않았습니다.' });

      if (req.method === 'GET' && pathname === '/api/meta-leads/forms') {
        try {
          const result = await metaLeadFormsForAdvertiser(tenantId, advertiserId, { fresh: qs.get('fresh') === '1' });
          return sendJson(res, 200, result);
        } catch (error) {
          console.error('[메타 잠재고객] 양식 목록 실패:', error?.message || error);
          return sendJson(res, 502, { error: '리드 양식을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' });
        }
      }

      // 내려받기 기록(이 광고주 것만, 최근 50건)
      if (req.method === 'GET' && pathname === '/api/meta-leads/downloads') {
        const r = await pgPool.query(
          `SELECT id, data, created_at AS "createdAt" FROM activity_logs
            WHERE tenant_id=$1 AND action=$2 AND data->>'advertiserId' = $3 ORDER BY created_at DESC LIMIT 50`,
          [tenantId, META_LEADS_DOWNLOAD_ACTION, advertiserId]
        );
        return sendJson(res, 200, r.rows.map(row => ({
          id: row.id, createdAt: row.createdAt, actor: row.data?.actor || '', formName: row.data?.formName || '', rowCount: Number(row.data?.rowCount) || 0,
          format: row.data?.format || '', from: row.data?.from || '', to: row.data?.to || '',
        })));
      }

      // ---- 구글 시트로 누적 보내기 설정(이 광고주 것만) ----
      if (pathname === '/api/meta-leads/sheet-syncs' || pathname.startsWith('/api/meta-leads/sheet-syncs/')) {
        const canManage = canManageLeadSheets(requester);
        const sa = googleServiceAccount();
        const loadRow = async (syncId) => {
          if (!/^\d+$/.test(String(syncId || ''))) return null;
          const r = await pgPool.query('SELECT * FROM meta_lead_sheet_syncs WHERE id=$1 AND tenant_id=$2 AND advertiser_id::text=$3', [syncId, tenantId, advertiserId]);
          return r.rows[0] || null;
        };
        if (req.method === 'GET' && pathname === '/api/meta-leads/sheet-syncs') {
          const r = await pgPool.query('SELECT * FROM meta_lead_sheet_syncs WHERE tenant_id=$1 AND advertiser_id::text=$2 ORDER BY created_at', [tenantId, advertiserId]);
          return sendJson(res, 200, { configured: Boolean(sa), serviceAccountEmail: canManage ? (sa?.clientEmail || '') : '', canManage, syncs: r.rows.map(leadSheetSyncView) });
        }
        if (!canManage) return sendJson(res, 403, { error: '시트 보내기 설정은 광고주 관리 권한이 있는 팀원만 바꿀 수 있어요.' });
        const findForm = async (formId) => {
          let list = await metaLeadFormsForAdvertiser(tenantId, advertiserId);
          let form = list.forms.find(f => f.id === formId);
          if (!form) { list = await metaLeadFormsForAdvertiser(tenantId, advertiserId, { fresh: true }); form = list.forms.find(f => f.id === formId); }
          return form || null;
        };
        // 이미 쓰는 시트의 제목 줄을 읽어 항목 짝짓기를 제안합니다(읽기만 하고 시트는 바꾸지 않음).
        if (req.method === 'POST' && pathname === '/api/meta-leads/sheet-syncs/header') {
          if (!sa) return sendJson(res, 400, { error: '서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 아직 설정되지 않았어요.' });
          const body = await readJson(req);
          const formId = cleanText(body?.formId, 60);
          if (!/^\d+$/.test(formId)) return sendJson(res, 400, { error: '양식을 골라 주세요.' });
          const spreadsheetId = parseSpreadsheetId(body?.sheetUrl);
          if (!spreadsheetId) return sendJson(res, 400, { error: '구글 시트 주소를 확인해 주세요.' });
          const other = await pgPool.query('SELECT 1 FROM meta_lead_sheet_syncs WHERE spreadsheet_id=$1 AND advertiser_id::text<>$2 LIMIT 1', [spreadsheetId, advertiserId]);
          if (other.rows.length) return sendJson(res, 409, { error: '이 시트는 다른 광고주가 쓰고 있어요. 광고주마다 다른 시트를 써 주세요.' });
          let form;
          try { form = await findForm(formId); } catch { return sendJson(res, 502, { error: '리드 양식을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' }); }
          if (!form) return sendJson(res, 404, { error: '이 광고주의 리드 양식이 아니에요.' });
          let info;
          try { info = await sheetInfo(spreadsheetId); } catch (error) { return sendJson(res, 400, { error: error?.message || '시트를 열지 못했어요.' }); }
          const wanted = String(body?.sheetName ?? '').trim();
          const sheetName = wanted && info.tabs.includes(wanted) ? wanted : (wanted ? '' : info.tabs[0] || '');
          if (!sheetName) return sendJson(res, 200, { title: info.title, tabs: info.tabs, tabFound: false });
          let rows;
          try { rows = await readSheetRows(spreadsheetId, sheetName, true); } catch (error) { return sendJson(res, 400, { error: error?.message || '시트를 읽지 못했어요.' }); }
          const header = trimHeader(rows[0]);
          if (!header.length) return sendJson(res, 200, { title: info.title, tabs: info.tabs, tabFound: true, sheetName, header: [], error: '이 탭 첫 줄에 제목이 없어요. 제목 줄이 있는 탭을 고르거나, "새 탭에 항목 골라 쌓기"를 써 주세요.' });
          const prev = (await pgPool.query('SELECT * FROM meta_lead_sheet_syncs WHERE advertiser_id::text=$1 AND form_id=$2', [advertiserId, formId])).rows[0];
          const samePrev = prev && prev.mode === 'match' && prev.spreadsheet_id === spreadsheetId && prev.sheet_name === sheetName
            && JSON.stringify(prev.match_header) === JSON.stringify(header);
          const mapping = samePrev ? normalizeSheetMapping(prev.match_mapping, header, form.questions) : suggestSheetMapping(header, form.questions);
          const formats = samePrev ? normalizeMatchFormats(prev.match_formats) : detectMatchFormats(rows, mapping, form.questions);
          return sendJson(res, 200, { title: info.title, tabs: info.tabs, tabFound: true, sheetName, header, mapping, formats, nextRow: nextEmptyRow(rows), filledRows: Math.max(0, nextEmptyRow(rows) - 2) });
        }
        if (req.method === 'POST' && pathname === '/api/meta-leads/sheet-syncs') {
          if (!sa) return sendJson(res, 400, { error: '서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 아직 설정되지 않았어요.' });
          const body = await readJson(req);
          const mode = body?.mode === 'match' ? 'match' : 'columns';
          const formId = cleanText(body?.formId, 60);
          if (!/^\d+$/.test(formId)) return sendJson(res, 400, { error: '양식을 골라 주세요.' });
          const spreadsheetId = parseSpreadsheetId(body?.sheetUrl);
          if (!spreadsheetId) return sendJson(res, 400, { error: '구글 시트 주소를 확인해 주세요.' });
          const sheetName = normalizeSheetName(body?.sheetName);
          const startDate = isKstDate(body?.startDate) ? body.startDate : kstToday();
          let form;
          try { form = await findForm(formId); } catch { return sendJson(res, 502, { error: '리드 양식을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' }); }
          if (!form) return sendJson(res, 404, { error: '이 광고주의 리드 양식이 아니에요.' });
          // 개인정보라 한 시트는 한 광고주만 씁니다.
          const other = await pgPool.query('SELECT 1 FROM meta_lead_sheet_syncs WHERE spreadsheet_id=$1 AND advertiser_id::text<>$2 LIMIT 1', [spreadsheetId, advertiserId]);
          if (other.rows.length) return sendJson(res, 409, { error: '이 시트는 다른 광고주가 쓰고 있어요. 광고주마다 다른 시트를 써 주세요.' });
          const prev = (await pgPool.query('SELECT columns, spreadsheet_id, sheet_name FROM meta_lead_sheet_syncs WHERE advertiser_id::text=$1 AND form_id=$2', [advertiserId, formId])).rows[0];
          let columns; let title = ''; let matchHeader = []; let matchMapping = []; let matchFormats = {};
          if (mode === 'match') {
            // 이미 쓰는 시트: 탭이 있어야 하고, 시트 제목 줄은 그대로 둡니다.
            let info; let rows;
            try {
              info = await sheetInfo(spreadsheetId);
              if (!info.tabs.includes(sheetName)) return sendJson(res, 400, { error: `시트에 '${sheetName}' 탭이 없어요.` });
              rows = await readSheetRows(spreadsheetId, sheetName, true);
            } catch (error) { return sendJson(res, 400, { error: error?.message || '시트를 열지 못했어요.' }); }
            title = info.title;
            matchHeader = trimHeader(rows[0]);
            if (!matchHeader.length) return sendJson(res, 400, { error: '이 탭 첫 줄에 제목이 없어요.' });
            matchMapping = normalizeSheetMapping(body?.mapping, matchHeader, form.questions);
            if (!matchMapping.some(Boolean)) return sendJson(res, 400, { error: '시트 열에 넣을 항목을 하나 이상 골라 주세요.' });
            matchFormats = normalizeMatchFormats(body?.formats);
            columns = matchMapping.filter(Boolean);
          } else {
            columns = normalizeSheetColumns(body?.columns, form.questions);
            if (!columns.length) return sendJson(res, 400, { error: '시트에 보낼 항목을 하나 이상 골라 주세요.' });
            let tab;
            try { tab = await prepareSheetTab(spreadsheetId, sheetName); }
            catch (error) { return sendJson(res, 400, { error: error?.message || '시트를 열지 못했어요.' }); }
            title = tab.title;
            const header = sheetHeader(columns, form.questions);
            // 이미 리드가 쌓인 탭에서 항목을 바꾸면 위아래 열이 어긋나니 새 탭을 쓰게 합니다.
            const sameTab = prev && prev.spreadsheet_id === spreadsheetId && prev.sheet_name === sheetName;
            if (sameTab && tab.hasRows && JSON.stringify(prev.columns || []) !== JSON.stringify(columns)) {
              return sendJson(res, 409, { error: '이미 리드가 쌓인 탭이라 항목을 바꾸면 열이 어긋나요. 항목을 바꾸려면 새 탭 이름을 적어 주세요.' });
            }
            try {
              const empty = !tab.firstRow.some(v => v.trim());
              const prevHeader = sameTab ? sheetHeader(prev.columns || [], form.questions) : null;
              // 제목 줄이 비어 있거나, 예전 설정의 제목 줄 그대로면 새 항목에 맞춰 바꿉니다(사람이 고친 제목 줄은 건드리지 않음).
              if (empty || (prevHeader && prevHeader.join('\u0001') === tab.firstRow.join('\u0001'))) await writeSheetHeader(spreadsheetId, sheetName, header);
            } catch (error) { return sendJson(res, 400, { error: error?.message || '시트 제목 줄을 쓰지 못했어요.' }); }
          }
          const actor = requester.name || requester.email || '';
          const saved = await pgPool.query(
            `INSERT INTO meta_lead_sheet_syncs (tenant_id, advertiser_id, form_id, form_name, spreadsheet_id, spreadsheet_title, sheet_name, columns, start_date, enabled, created_by, mode, match_header, match_mapping, match_formats)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,true,$10,$11,$12::jsonb,$13::jsonb,$14::jsonb)
             ON CONFLICT (advertiser_id, form_id) DO UPDATE SET form_name=EXCLUDED.form_name, spreadsheet_id=EXCLUDED.spreadsheet_id, spreadsheet_title=EXCLUDED.spreadsheet_title,
               sheet_name=EXCLUDED.sheet_name, columns=EXCLUDED.columns, start_date=EXCLUDED.start_date, enabled=true, last_error=NULL, updated_at=now(),
               mode=EXCLUDED.mode, match_header=EXCLUDED.match_header, match_mapping=EXCLUDED.match_mapping, match_formats=EXCLUDED.match_formats
             RETURNING *`,
            [tenantId, advertiserId, formId, form.name, spreadsheetId, title, sheetName, JSON.stringify(columns), startDate, actor, mode,
              JSON.stringify(matchHeader), JSON.stringify(matchMapping), JSON.stringify(matchFormats)]
          );
          // 시트나 탭을 바꾸면 새 시트에는 처음부터 다시 쌓습니다.
          if (prev && (prev.spreadsheet_id !== spreadsheetId || prev.sheet_name !== sheetName)) {
            await pgPool.query('DELETE FROM meta_lead_sheet_sent WHERE sync_id=$1', [saved.rows[0].id]);
            await pgPool.query('UPDATE meta_lead_sheet_syncs SET last_run_at=NULL, total_sent=0, last_sent=0 WHERE id=$1', [saved.rows[0].id]);
          }
          // 저장만 하고 보내기는 다음 차례(또는 '지금 보내기')에 할 수도 있습니다.
          const result = body?.sendNow === false ? { sent: 0, error: null, skipped: true } : await runMetaLeadSheetSync((await loadRow(saved.rows[0].id)) || saved.rows[0], 'setup', actor);
          return sendJson(res, 200, { sync: leadSheetSyncView(await loadRow(saved.rows[0].id)), result });
        }
        if (req.method === 'POST' && pathname === '/api/meta-leads/sheet-syncs/run') {
          const row = await loadRow(qs.get('id'));
          if (!row) return sendJson(res, 404, { error: '설정을 찾지 못했어요.' });
          if (!sa) return sendJson(res, 400, { error: '서버에 구글 서비스 계정이 아직 설정되지 않았어요.' });
          const result = await runMetaLeadSheetSync(row, 'manual', requester.name || requester.email || '');
          return sendJson(res, 200, { sync: leadSheetSyncView(await loadRow(row.id)), result });
        }
        if (req.method === 'POST' && pathname === '/api/meta-leads/sheet-syncs/enabled') {
          const row = await loadRow(qs.get('id'));
          if (!row) return sendJson(res, 404, { error: '설정을 찾지 못했어요.' });
          const body = await readJson(req);
          await pgPool.query('UPDATE meta_lead_sheet_syncs SET enabled=$2, updated_at=now() WHERE id=$1', [row.id, body?.enabled === true]);
          return sendJson(res, 200, { sync: leadSheetSyncView(await loadRow(row.id)) });
        }
        if (req.method === 'DELETE' && pathname === '/api/meta-leads/sheet-syncs') {
          const row = await loadRow(qs.get('id'));
          if (!row) return sendJson(res, 404, { error: '설정을 찾지 못했어요.' });
          await pgPool.query('DELETE FROM meta_lead_sheet_syncs WHERE id=$1', [row.id]);
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 404, { error: '없는 요청입니다.' });
      }

      if (req.method === 'GET' && (pathname === '/api/meta-leads/leads' || pathname === '/api/meta-leads/export')) {
        const formId = cleanText(qs.get('formId') || '', 60);
        if (!/^\d+$/.test(formId)) return sendJson(res, 400, { error: '양식을 골라 주세요.' });
        const range = normalizeLeadRange(qs.get('from') || '', qs.get('to') || '');
        if ('error' in range) return sendJson(res, 400, { error: range.error });
        let form;
        try {
          // 넘어온 양식 ID가 이 광고주 페이지의 양식인지 서버에서 다시 확인합니다(다른 광고주 양식 차단).
          let list = await metaLeadFormsForAdvertiser(tenantId, advertiserId);
          form = list.forms.find(f => f.id === formId);
          if (!form) { list = await metaLeadFormsForAdvertiser(tenantId, advertiserId, { fresh: true }); form = list.forms.find(f => f.id === formId); }
        } catch (error) {
          console.error('[메타 잠재고객] 양식 확인 실패:', error?.message || error);
          return sendJson(res, 502, { error: '리드 양식을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' });
        }
        if (!form) return sendJson(res, 404, { error: '이 광고주의 리드 양식이 아니에요.' });
        let result;
        try {
          result = await metaFetchLeads(form, range);
        } catch (error) {
          console.error('[메타 잠재고객] 응답 조회 실패:', { formId, error: error?.message || String(error) });
          return sendJson(res, 502, { error: `Meta에서 응답을 받지 못했어요: ${error?.message || '알 수 없는 오류'}` });
        }
        const table = leadTable(form.questions, result.leads);
        if (pathname === '/api/meta-leads/leads') {
          return sendJson(res, 200, {
            form: { id: form.id, name: form.name, pageName: form.pageName, status: form.status },
            from: range.from, to: range.to, header: table[0], rows: table.slice(1), count: result.leads.length,
            truncated: result.truncated, adFieldsMissing: result.adFieldsMissing, max: MAX_LEADS_PER_REQUEST,
          });
        }
        const format = qs.get('format') === 'csv' ? 'csv' : 'xlsx';
        const advRes = await pgPool.query('SELECT name FROM advertisers WHERE id::text=$1', [advertiserId]);
        const advertiserName = advRes.rows[0]?.name || '';
        const base = `${safeFileName(advertiserName)}_${safeFileName(form.name)}_${range.from}_${range.to}`;
        let body; let contentType; let fileName;
        if (format === 'csv') {
          body = Buffer.from(toLeadCsv(table), 'utf8'); contentType = 'text/csv; charset=utf-8'; fileName = `${base}.csv`;
        } else {
          // 모든 칸을 글자(문자열)로 넣어 수식이 만들어지지 않습니다.
          const sheet = XLSX.utils.aoa_to_sheet(table.map(row => row.map(v => String(v ?? ''))));
          sheet['!cols'] = table[0].map((h, i) => ({ wch: i === 0 ? 20 : Math.min(40, Math.max(10, String(h).length * 2)) }));
          const book = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(book, sheet, '잠재고객');
          body = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
          contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; fileName = `${base}.xlsx`;
        }
        // 기록에는 누가·언제·어느 양식·몇 건만 남깁니다(리드 내용은 남기지 않음).
        await addLog({
          action: META_LEADS_DOWNLOAD_ACTION, advertiserId, advertiserName, channel: 'meta', formId: form.id, formName: form.name,
          rowCount: result.leads.length, count: result.leads.length, format, from: range.from, to: range.to,
          actor: requester.name || requester.email || '',
        });
        res.writeHead(200, {
          ...SECURITY_HEADERS, 'Content-Type': contentType, 'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="leads.${format}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        });
        res.end(body);
        return true;
      }
      return sendJson(res, 404, { error: '없는 요청입니다.' });
    }

    // ---- Meta 광고 API 연동 ----
    if (req.method === 'GET' && pathname === '/api/integrations/meta/status') {
      return sendJson(res, 200, { configured: metaConfigured() });
    }

    // ---- 카카오모먼트 연동 ----
    // 카카오모먼트 메시지광고 성과: 발송일이 기간 안에 든 메시지들(메시지별 누적 성과)
    if (req.method === 'GET' && pathname === '/api/kakao-messages') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!pgPool) return sendJson(res, 200, { rows: [], totals: summarizeMessageAds([]) });
      const q = new URL(req.url, 'http://x').searchParams;
      const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
      const from = isDate(q.get('from')) ? q.get('from') : kakaoKstDate(new Date(), -29);
      const to = isDate(q.get('to')) ? q.get('to') : kakaoKstDate(new Date());
      const advertiserId = cleanText(q.get('advertiserId') || '', 120);
      if (advertiserId && !canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: CAMPAIGN_ACCESS_DENIED });
      const tenantId = await getCurrentTenantId();
      const scoped = !(requester.isOwner || !requester.advertiserIds);
      const params = [tenantId, from, to];
      let where = `k.tenant_id=$1 AND k.send_date BETWEEN $2 AND $3`;
      if (advertiserId) { params.push(advertiserId); where += ` AND k.advertiser_id::text=$${params.length}`; }
      else if (scoped) { params.push(requester.advertiserIds); where += ` AND k.advertiser_id::text = ANY($${params.length}::text[])`; }
      const r = await pgPool.query(
        `SELECT k.*, to_char(k.send_date, 'YYYY-MM-DD') AS send_date_text, a.name AS advertiser_name FROM kakao_message_ads k JOIN advertisers a ON a.id = k.advertiser_id WHERE ${where} ORDER BY k.send_date DESC, k.send_at DESC NULLS LAST LIMIT 2000`, params);
      const rows = r.rows.map(x => ({
        advertiserId: String(x.advertiser_id), advertiserName: x.advertiser_name, adAccountId: x.ad_account_id, messageAdId: x.message_ad_id,
        channelName: x.channel_name || '', name: x.name || '', status: x.status || '', messageType: x.message_type || '',
        sendAt: x.send_at || '', sendDate: x.send_date_text || '',
        cost: Number(x.cost) || 0, msgSend: Number(x.msg_send) || 0, msgSendFail: Number(x.msg_send_fail) || 0, msgOpen: Number(x.msg_open) || 0, msgClick: Number(x.msg_click) || 0,
        purchases: Number(x.purchases) || 0, revenue: Number(x.revenue) || 0, conversionsCheckedAt: x.conversions_checked_at || null,
        updatedAt: x.updated_at,
      }));
      return sendJson(res, 200, { from, to, rows, totals: summarizeMessageAds(rows) });
    }
    if (req.method === 'GET' && pathname === '/api/integrations/kakao-moment/status') {
      const tenantId = await getCurrentTenantId();
      const auth = pgPool ? await getKakaoMomentAuth(tenantId).catch(() => null) : null;
      return sendJson(res, 200, {
        configured: kakaoMomentConfigured(),
        missing: kakaoMomentMissingEnv(),
        redirectUri: kakaoMomentRedirectUri(),
        connected: Boolean(auth?.token),
        connectedAt: auth?.connected_at || null,
        lastUsedAt: auth?.last_used_at || null,
        lastError: auth?.last_error || null,
        accessibleAccounts: Array.isArray(auth?.ad_account_ids?.adAccountIds) ? auth.ad_account_ids.adAccountIds : [],
      });
    }
    if (req.method === 'POST' && pathname === '/api/integrations/kakao-moment/authorize-url') {
      if (denyUnlessPermitted(res, req.requester, 'settings.manage')) return true;
      if (!kakaoMomentConfigured()) return sendJson(res, 400, { error: `카카오모먼트 환경변수가 설정되지 않았습니다: ${kakaoMomentMissingEnv().join(', ')}` });
      if (!JWT_SECRET) return sendJson(res, 400, { error: 'JWT_SECRET이 설정되지 않았습니다.' });
      const tenantId = await getCurrentTenantId();
      const state = signKakaoState({ tenantId, userId: String(req.requester.id || '') }, JWT_SECRET);
      return sendJson(res, 200, { url: buildKakaoAuthorizeUrl({ clientId: KAKAO_REST_API_KEY, redirectUri: kakaoMomentRedirectUri(), scope: KAKAO_MOMENT_SCOPE, state }) });
    }
    if (req.method === 'GET' && pathname === '/api/integrations/kakao-moment/accounts') {
      if (denyUnlessPermitted(res, req.requester, 'settings.manage')) return true;
      try {
        const tenantId = await getCurrentTenantId();
        const token = await getKakaoMomentToken(tenantId);
        const accounts = await kakaoMomentListAdAccounts(token);
        await pgPool.query(`UPDATE kakao_moment_auth SET last_used_at=now(), last_error=NULL WHERE tenant_id=$1`, [tenantId]).catch(() => {});
        const requester = req.requester;
        let allowed = null;
        if (!requester.isOwner && Array.isArray(requester.advertiserIds)) {
          const rows = await pgPool.query(
            `SELECT account_id FROM media_accounts WHERE tenant_id=$1 AND channel='kakao' AND advertiser_id::text = ANY($2::text[])`,
            [tenantId, requester.advertiserIds]
          );
          allowed = new Set(rows.rows.map(r => String(r.account_id)));
        }
        return sendJson(res, 200, { accounts: allowed ? accounts.filter(a => allowed.has(a.account_id)) : accounts });
      } catch (error) {
        const tenantId = await getCurrentTenantId().catch(() => null);
        if (tenantId && pgPool) await pgPool.query(`UPDATE kakao_moment_auth SET last_error=$2 WHERE tenant_id=$1`, [tenantId, cleanText(error?.message || '', 300)]).catch(() => {});
        return sendJson(res, error?.status === 400 ? 400 : 502, { error: error instanceof Error ? error.message : '카카오모먼트 API 호출에 실패했습니다.' });
      }
    }
    if (req.method === 'POST' && pathname === '/api/integrations/kakao-moment/disconnect') {
      if (denyUnlessPermitted(res, req.requester, 'settings.manage')) return true;
      const tenantId = await getCurrentTenantId();
      const auth = await getKakaoMomentAuth(tenantId).catch(() => null);
      if (auth?.token) {
        try {
          await fetch(`${KAKAO_API_BASE}/v1/business/revoke`, { method: 'POST', headers: { Authorization: `Bearer ${auth.token}` }, signal: AbortSignal.timeout(15_000) });
        } catch (error) { console.warn('[카카오모먼트] 토큰 철회 실패(저장분만 지움):', error?.message || error); }
      }
      await pgPool.query(`DELETE FROM kakao_moment_auth WHERE tenant_id=$1`, [tenantId]);
      return sendJson(res, 200, { ok: true });
    }

    // ---- Google Ads API 연동 ----
    if (req.method === 'GET' && pathname === '/api/integrations/google/status') {
      return sendJson(res, 200, { configured: googleAdsConfigured() && Boolean(GOOGLE_ADS_LOGIN_CUSTOMER_ID), missing: googleAdsMissingEnv(), apiVersion: GOOGLE_ADS_API_VERSION });
    }
    if (req.method === 'GET' && pathname === '/api/integrations/google/accounts') {
      if (!googleAdsConfigured()) return sendJson(res, 400, { error: `구글 광고 API 환경변수가 설정되지 않았습니다: ${googleAdsMissingEnv().join(', ')}` });
      // Meta 계정 목록과 같은 권한 기준: settings.manage 권한 또는 owner만 MCC 하위 계정 목록을 봅니다.
      if (denyUnlessPermitted(res, req.requester, 'settings.manage')) return true;
      try {
        const accounts = await googleAdsListAccounts();
        const tenantId = await getCurrentTenantId();
        const requester = req.requester;
        let allowedAccountIds = null;
        if (!requester.isOwner && Array.isArray(requester.advertiserIds)) {
          const rows = await pgPool.query(
            `SELECT account_id FROM media_accounts WHERE tenant_id=$1 AND channel='google' AND advertiser_id::text = ANY($2::text[])`,
            [tenantId, requester.advertiserIds]
          );
          allowedAccountIds = new Set(rows.rows.map(r => r.account_id));
        }
        const filtered = allowedAccountIds ? accounts.filter(a => allowedAccountIds.has(a.account_id)) : accounts;
        return sendJson(res, 200, { accounts: filtered });
      } catch (error) {
        return sendJson(res, 502, { error: error instanceof Error ? error.message : '구글 광고 API 호출에 실패했습니다.' });
      }
    }

    // ---- 보고서 관리 ---------------------------------------------------------------
    // 보고서도 대시보드/인사이트와 완전히 동일한 중앙 dailyMetrics를 사용합니다.
    // 보고서 요청 시 외부 매체 API를 다시 호출하지 않으므로 같은 광고주·같은 기간의 숫자는 항상 동일합니다.
    if (req.method === 'POST' && pathname === '/api/reports/daily-performance') {
      const body = await readJson(req);
      const advertiserName = cleanText(body.advertiserName || '', 120);
      const month = cleanText(body.month || '', 7);
      const platforms = Array.isArray(body.platforms) ? body.platforms : [];
      const [yearStr, monthStr] = month.split('-');
      const year = Number(yearStr), monthNum = Number(monthStr);
      if (!advertiserName || !year || !monthNum) return sendJson(res, 400, { error: 'advertiserName과 month가 필요합니다.' });

      const tenantId = await getCurrentTenantId();
      // 해당 월의 일별 성과만 읽습니다(예전엔 전체 기간·전체 테이블을 읽었음).
      const db = await pgReadDb(tenantId, { tables: ['daily'], from: `${yearStr}-${String(monthNum).padStart(2, '0')}-01`, to: `${yearStr}-${String(monthNum).padStart(2, '0')}-31` });
      const advertiser = db.advertisers.find(a => a.name === advertiserName);
      if (!advertiser) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      if (!canAccessAdvertiser(req.requester, advertiser.id)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
      const daysInMonth = new Date(year, monthNum, 0).getDate();
      const pad = n => String(n).padStart(2, '0');
      const since = `${year}-${pad(monthNum)}-01`;
      const monthEndIso = `${year}-${pad(monthNum)}-${pad(daysInMonth)}`;
      const todayIso = new Date().toISOString().slice(0, 10);
      const until = monthEndIso > todayIso ? todayIso : monthEndIso;
      const requestedChannels = new Map([['메타','meta'],['네이버','naver'],['구글','google'],['당근','daangn'],['카카오','kakao'],['틱톡','tiktok']]);
      const selected = platforms.length ? platforms : [...requestedChannels.keys()];
      const source = {};
      const statuses = [];

      for (const label of selected) {
        const channel = requestedChannels.get(label);
        if (!channel) continue;
        const account = (advertiser.accounts || []).find(a => a.channel === channel);
        if (!account || account.status !== 'connected') { statuses.push({ channel, label, status: 'disconnected' }); continue; }
        if (!IMPLEMENTED_METRIC_CHANNELS.has(channel)) { statuses.push({ channel, label, status: 'connector_unimplemented' }); continue; }
        if (account.last_sync_error) { statuses.push({ channel, label, status: 'error', error: account.last_sync_error }); continue; }
        const rows = (db.dailyMetrics || []).filter(r => String(r.advertiserId) === String(advertiser.id) && r.channel === channel && r.date >= since && r.date <= until);
        const byDate = new Map(rows.map(r => [r.date, r]));
        const impressions=[], clicks=[], spend=[], leads=[], purchases=[], revenue=[];
        for (let day=1;day<=daysInMonth;day++) {
          const iso=`${year}-${pad(monthNum)}-${pad(day)}`; const row=byDate.get(iso);
          impressions.push(metricNumber(row?.impressions)); clicks.push(metricNumber(row?.clicks)); spend.push(metricNumber(row?.spend)); leads.push(metricNumber(row?.dbCount)); purchases.push(metricNumber(row?.purchases)); revenue.push(metricNumber(row?.revenue));
        }
        source[label]={ impressions, clicks, spend, leads, purchases, revenue };
        statuses.push({ channel, label, status: 'connected', lastSyncedAt: account.last_synced_at || null, rowCount: rows.length });
      }
      return sendJson(res, 200, { ok: true, source, statuses, mode: 'central-metrics', from: since, to: until, collectedAt: new Date().toISOString() });
    }
    if (req.method === 'GET' && pathname === '/api/integrations/meta/accounts') {
      if (!metaConfigured()) return sendJson(res, 400, { error: 'META_ACCESS_TOKEN이 설정되지 않았습니다.' });
      // 매체 계정 목록은 설정 권한(settings.manage) 또는 owner만 볼 수 있습니다.
      // 로그인만 되면 전체 Meta 광고계정 목록이 노출되는 BOLA P0 취약점을 차단합니다.
      if (denyUnlessPermitted(res, req.requester, 'settings.manage')) return true;
      try {
        const accounts = await metaListAdAccounts();
        // 현재 사용자가 접근 가능한 광고주의 media_accounts에 등록된 계정만 반환합니다.
        const tenantId = await getCurrentTenantId();
        const requester = req.requester;
        let allowedAccountIds = null;
        if (!requester.isOwner && Array.isArray(requester.advertiserIds)) {
          const rows = await pgPool.query(
            `SELECT account_id, extra_account_ids FROM media_accounts WHERE tenant_id=$1 AND channel='meta' AND advertiser_id::text = ANY($2::text[])`,
            [tenantId, requester.advertiserIds]
          );
          allowedAccountIds = new Set(rows.rows.flatMap(r => accountIdsOfRow(r)));
        }
        const filtered = allowedAccountIds
          ? accounts.filter(a => allowedAccountIds.has(a.account_id) || allowedAccountIds.has(a.id))
          : accounts;
        return sendJson(res, 200, { accounts: filtered });
      } catch (error) {
        return sendJson(res, 502, { error: error instanceof Error ? error.message : 'Meta API 호출에 실패했습니다.' });
      }
    }
    if (req.method === 'GET' && pathname === '/api/integrations/meta/insights') {
      if (!metaConfigured()) return sendJson(res, 400, { error: 'META_ACCESS_TOKEN이 설정되지 않았습니다.' });
      const query = new URLSearchParams((req.url || '').split('?')[1] || '');
      const accountId = query.get('accountId');
      const since = query.get('since');
      const until = query.get('until');
      if (!accountId || !since || !until) return sendJson(res, 400, { error: 'accountId, since, until 파라미터가 모두 필요합니다.' });
      // 요청한 accountId가 현재 사용자 범위의 광고주에 등록된 계정인지 DB에서 검증합니다.
      // 임의 accountId로 타 광고주 데이터를 조회하는 BOLA P0 취약점을 차단합니다.
      const tenantId = await getCurrentTenantId();
      const requester = req.requester;
      if (!requester.isOwner) {
        const normalizedId = accountId.startsWith('act_') ? accountId.replace(/^act_/, '') : accountId;
        const scopeCheck = await pgPool.query(
          `SELECT id FROM media_accounts WHERE tenant_id=$1 AND channel='meta' AND (account_id=$2 OR account_id=$3 OR $2 = ANY(extra_account_ids) OR $3 = ANY(extra_account_ids))
           ${Array.isArray(requester.advertiserIds) ? 'AND advertiser_id::text = ANY($4::text[])' : ''}`,
          Array.isArray(requester.advertiserIds)
            ? [tenantId, accountId, normalizedId, requester.advertiserIds]
            : [tenantId, accountId, normalizedId]
        );
        if (!scopeCheck.rows[0]) return sendJson(res, 403, { error: '해당 광고 계정에 대한 접근 권한이 없습니다.' });
      }
      try {
        const rows = await metaFetchInsights(accountId, since, until);
        return sendJson(res, 200, { rows });
      } catch (error) {
        return sendJson(res, 502, { error: error instanceof Error ? error.message : 'Meta API 호출에 실패했습니다.' });
      }
    }

    // ---- 중앙 성과 데이터 저장소(dailyMetrics / creativeMetrics / keywordMetrics) -------
    // 매체 계정 연동(설정 > 매체 계정 연동 > 광고 매체 계정)에서 연결에 성공하면 이 저장소에
    // 데이터를 채워 넣고, 보고서/통합 홈/캠페인 관리/소재 관리/키워드 관리 등 모든 화면이
    // 이 한 곳만 읽습니다.
    function metricNumber(value) { return Number(value || 0) || 0; }
    async function upsertDailyMetrics(tenantId, advertiserId, channel, rows) {
      const valid = (rows || []).filter(r => r.date);
      if (!valid.length) return;
      await pgQueryWithRetry(
        `INSERT INTO daily_metrics (tenant_id, advertiser_id, channel, date, impressions, clicks, spend, db_count, purchases, revenue, add_to_cart, complete_registration, initiate_checkout, unconfirmed_count)
         SELECT $1, $2, $3, d, imp, clk, sp, dbc, pur, rev, atc, creg, ichk, unc
         FROM UNNEST($4::date[], $5::bigint[], $6::bigint[], $7::numeric[], $8::bigint[], $9::bigint[], $10::numeric[], $11::bigint[], $12::bigint[], $13::bigint[], $14::bigint[]) AS t(d, imp, clk, sp, dbc, pur, rev, atc, creg, ichk, unc)
         ON CONFLICT (advertiser_id, channel, date) DO UPDATE SET
           impressions=EXCLUDED.impressions, clicks=EXCLUDED.clicks, spend=EXCLUDED.spend,
           db_count=EXCLUDED.db_count, purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue,
           add_to_cart=EXCLUDED.add_to_cart, complete_registration=EXCLUDED.complete_registration, initiate_checkout=EXCLUDED.initiate_checkout,
           unconfirmed_count=EXCLUDED.unconfirmed_count, updated_at=now()`,
        [tenantId, advertiserId, channel,
         valid.map(r => r.date), valid.map(r => metricNumber(r.impressions)), valid.map(r => metricNumber(r.clicks)),
         valid.map(r => metricNumber(r.spend)), valid.map(r => metricNumber(r.dbCount)), valid.map(r => metricNumber(r.purchases)), valid.map(r => metricNumber(r.revenue)),
         valid.map(r => metricNumber(r.addToCart)), valid.map(r => metricNumber(r.completeRegistration)), valid.map(r => metricNumber(r.initiateCheckout)),
         valid.map(r => metricNumber(r.unconfirmed))]
      );
    }
    async function readStoredDailyMetrics(tenantId, advertiserId, channel, since, until) {
      const result = await pgQueryWithRetry(
        `SELECT to_char(date, 'YYYY-MM-DD') AS date, impressions, clicks, spend, db_count, purchases, revenue, unconfirmed_count
           FROM daily_metrics
          WHERE tenant_id=$1 AND advertiser_id=$2 AND channel=$3 AND date BETWEEN $4::date AND $5::date
          ORDER BY date`,
        [tenantId, advertiserId, channel, since, until]
      );
      return result.rows.map(row => ({
        date: row.date,
        impressions: metricNumber(row.impressions),
        clicks: metricNumber(row.clicks),
        spend: metricNumber(row.spend),
        dbCount: metricNumber(row.db_count),
        purchases: metricNumber(row.purchases),
        revenue: metricNumber(row.revenue),
        unconfirmed: metricNumber(row.unconfirmed_count),
      }));
    }

    async function upsertCampaignDailyMetrics(tenantId, advertiserId, channel, rows) {
      const valid = (rows || []).filter(r => r.date && r.campaignId);
      if (!valid.length) return;
      await pgQueryWithRetry(
        `INSERT INTO campaign_daily_metrics (tenant_id, advertiser_id, channel, campaign_id, campaign_name, campaign_type, date, impressions, clicks, spend, db_count, purchases, revenue, add_to_cart, complete_registration, initiate_checkout, unconfirmed_count)
         SELECT $1, $2, $3, cid, cname, ctype, d, imp, clk, sp, dbc, pur, rev, atc, creg, ichk, unc
         FROM UNNEST($4::text[], $5::text[], $6::text[], $7::date[], $8::bigint[], $9::bigint[], $10::numeric[], $11::bigint[], $12::bigint[], $13::numeric[], $14::bigint[], $15::bigint[], $16::bigint[], $17::bigint[]) AS t(cid, cname, ctype, d, imp, clk, sp, dbc, pur, rev, atc, creg, ichk, unc)
         ON CONFLICT (advertiser_id, channel, campaign_id, date) DO UPDATE SET
           campaign_name=EXCLUDED.campaign_name, campaign_type=EXCLUDED.campaign_type, impressions=EXCLUDED.impressions, clicks=EXCLUDED.clicks,
           spend=EXCLUDED.spend, db_count=EXCLUDED.db_count, purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue,
           add_to_cart=EXCLUDED.add_to_cart, complete_registration=EXCLUDED.complete_registration, initiate_checkout=EXCLUDED.initiate_checkout,
           unconfirmed_count=EXCLUDED.unconfirmed_count, updated_at=now()`,
        [tenantId, advertiserId, channel,
         valid.map(r => String(r.campaignId)), valid.map(r => r.campaignName || String(r.campaignId)), valid.map(r => r.campaignType || ''), valid.map(r => r.date),
         valid.map(r => metricNumber(r.impressions)), valid.map(r => metricNumber(r.clicks)), valid.map(r => metricNumber(r.spend)),
         valid.map(r => metricNumber(r.dbCount)), valid.map(r => metricNumber(r.purchases)), valid.map(r => metricNumber(r.revenue)),
         valid.map(r => metricNumber(r.addToCart)), valid.map(r => metricNumber(r.completeRegistration)), valid.map(r => metricNumber(r.initiateCheckout)),
         valid.map(r => metricNumber(r.unconfirmed))]
      );
    }
    /** 여러 유형(campaign/adset/creative/keyword)의 상태를 한 번에 저장합니다. */
async function upsertEntityStatuses(tenantId, advertiserId, channel, byType) {
  for (const [entityType, rows] of Object.entries(byType || {})) {
    const valid = (rows || []).filter(r => r.id);
    if (!valid.length) continue;
    await pgQueryWithRetry(
      `INSERT INTO ad_entity_status (tenant_id, advertiser_id, channel, entity_type, entity_id, entity_name, status, checked_at)
       SELECT $1, $2, $3, $4, eid, ename, est, now()
       FROM UNNEST($5::text[], $6::text[], $7::text[]) AS t(eid, ename, est)
       ON CONFLICT (tenant_id, advertiser_id, channel, entity_type, entity_id)
       DO UPDATE SET entity_name = EXCLUDED.entity_name, status = EXCLUDED.status, checked_at = now()`,
      [tenantId, advertiserId, channel, entityType, valid.map(r => String(r.id)), valid.map(r => r.name || String(r.id)), valid.map(r => r.status || 'unknown')]
    );
  }
}
async function upsertCreativeDailyMetrics(tenantId, advertiserId, channel, rows) {
      const valid = (rows || []).filter(r => r.date && r.adId);
      if (!valid.length) return;
      await pgQueryWithRetry(
        `INSERT INTO creative_daily_metrics (tenant_id, advertiser_id, channel, campaign_id, campaign_name, campaign_type, adgroup_id, adgroup_name, ad_id, ad_name, date, impressions, clicks, spend, db_count, purchases, revenue, thumbnail_url, media_type, video_url, title, body, description, cta, carousel_images, add_to_cart, complete_registration, initiate_checkout, unconfirmed_count)
         SELECT $1, $2, $3, cid, cname, ctype, agid, agname, aid, aname, d, imp, clk, sp, dbc, pur, rev, thumb, mtype, vurl, ttl, bdy, desc_, cta_, cimg::jsonb, atc, creg, ichk, unc
         FROM UNNEST($4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::date[], $12::bigint[], $13::bigint[], $14::numeric[], $15::bigint[], $16::bigint[], $17::numeric[], $18::text[], $19::text[], $20::text[], $21::text[], $22::text[], $23::text[], $24::text[], $25::text[], $26::bigint[], $27::bigint[], $28::bigint[], $29::bigint[])
           AS t(cid, cname, ctype, agid, agname, aid, aname, d, imp, clk, sp, dbc, pur, rev, thumb, mtype, vurl, ttl, bdy, desc_, cta_, cimg, atc, creg, ichk, unc)
         ON CONFLICT (advertiser_id, channel, ad_id, date) DO UPDATE SET
           campaign_id=EXCLUDED.campaign_id, campaign_name=EXCLUDED.campaign_name, campaign_type=EXCLUDED.campaign_type, adgroup_id=EXCLUDED.adgroup_id, adgroup_name=EXCLUDED.adgroup_name,
           ad_name=EXCLUDED.ad_name, impressions=EXCLUDED.impressions, clicks=EXCLUDED.clicks, spend=EXCLUDED.spend,
           db_count=EXCLUDED.db_count, purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue,
           thumbnail_url=EXCLUDED.thumbnail_url, media_type=EXCLUDED.media_type, video_url=EXCLUDED.video_url, title=EXCLUDED.title,
           body=EXCLUDED.body, description=EXCLUDED.description, cta=EXCLUDED.cta, carousel_images=EXCLUDED.carousel_images,
           add_to_cart=EXCLUDED.add_to_cart, complete_registration=EXCLUDED.complete_registration, initiate_checkout=EXCLUDED.initiate_checkout,
           unconfirmed_count=EXCLUDED.unconfirmed_count, updated_at=now()`,
        [tenantId, advertiserId, channel,
         valid.map(r => r.campaignId || ''), valid.map(r => r.campaignName || ''), valid.map(r => r.campaignType || ''), valid.map(r => r.adgroupId || ''), valid.map(r => r.adgroupName || ''),
         valid.map(r => String(r.adId)), valid.map(r => r.adName || String(r.adId)), valid.map(r => r.date),
         valid.map(r => metricNumber(r.impressions)), valid.map(r => metricNumber(r.clicks)), valid.map(r => metricNumber(r.spend)),
         valid.map(r => metricNumber(r.dbCount)), valid.map(r => metricNumber(r.purchases)), valid.map(r => metricNumber(r.revenue)),
         valid.map(r => r.thumbnailUrl || null), valid.map(r => r.mediaType || null), valid.map(r => r.videoUrl || null), valid.map(r => r.title || ''),
         valid.map(r => r.body || ''), valid.map(r => r.description || ''), valid.map(r => r.cta || ''),
         valid.map(r => JSON.stringify(r.carouselImages || null)),
         valid.map(r => metricNumber(r.addToCart)), valid.map(r => metricNumber(r.completeRegistration)), valid.map(r => metricNumber(r.initiateCheckout)),
         valid.map(r => metricNumber(r.unconfirmed))]
      );
    }
    async function upsertKeywordDailyMetrics(tenantId, advertiserId, channel, rows) {
      const valid = (rows || []).filter(r => r.date && (r.keywordId || r.keyword));
      if (!valid.length) return;
      await pgQueryWithRetry(
        `INSERT INTO keyword_daily_metrics (tenant_id, advertiser_id, channel, campaign_id, campaign_name, campaign_type, adgroup_id, adgroup_name, keyword_id, keyword, date, impressions, clicks, spend, db_count, purchases, revenue, add_to_cart, complete_registration, initiate_checkout, unconfirmed_count)
         SELECT $1, $2, $3, cid, cname, ctype, agid, agname, kwid, kw, d, imp, clk, sp, dbc, pur, rev, atc, creg, ichk, unc
         FROM UNNEST($4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::date[], $12::bigint[], $13::bigint[], $14::numeric[], $15::bigint[], $16::bigint[], $17::numeric[], $18::bigint[], $19::bigint[], $20::bigint[], $21::bigint[])
           AS t(cid, cname, ctype, agid, agname, kwid, kw, d, imp, clk, sp, dbc, pur, rev, atc, creg, ichk, unc)
         ON CONFLICT (advertiser_id, channel, keyword_id, keyword, date) DO UPDATE SET
           campaign_id=EXCLUDED.campaign_id, campaign_name=EXCLUDED.campaign_name, campaign_type=EXCLUDED.campaign_type, adgroup_id=EXCLUDED.adgroup_id, adgroup_name=EXCLUDED.adgroup_name,
           impressions=EXCLUDED.impressions, clicks=EXCLUDED.clicks, spend=EXCLUDED.spend,
           db_count=EXCLUDED.db_count, purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue,
           add_to_cart=EXCLUDED.add_to_cart, complete_registration=EXCLUDED.complete_registration, initiate_checkout=EXCLUDED.initiate_checkout,
           unconfirmed_count=EXCLUDED.unconfirmed_count, updated_at=now()`,
        [tenantId, advertiserId, channel,
         valid.map(r => r.campaignId || ''), valid.map(r => r.campaignName || ''), valid.map(r => r.campaignType || ''), valid.map(r => r.adgroupId || ''), valid.map(r => r.adgroupName || ''),
         valid.map(r => r.keywordId || ''), valid.map(r => r.keyword || r.keywordId), valid.map(r => r.date),
         valid.map(r => metricNumber(r.impressions)), valid.map(r => metricNumber(r.clicks)), valid.map(r => metricNumber(r.spend)),
         valid.map(r => metricNumber(r.dbCount)), valid.map(r => metricNumber(r.purchases)), valid.map(r => metricNumber(r.revenue)),
         valid.map(r => metricNumber(r.addToCart)), valid.map(r => metricNumber(r.completeRegistration)), valid.map(r => metricNumber(r.initiateCheckout)),
         valid.map(r => metricNumber(r.unconfirmed))]
      );
    }
    function aggregateMetricRows(rows) {
      return (rows || []).reduce((a, r) => ({ impressions: a.impressions + metricNumber(r.impressions), clicks: a.clicks + metricNumber(r.clicks), spend: a.spend + metricNumber(r.spend), dbCount: a.dbCount + metricNumber(r.dbCount), purchases: a.purchases + metricNumber(r.purchases), unconfirmed: a.unconfirmed + metricNumber(r.unconfirmed), revenue: a.revenue + metricNumber(r.revenue) }), { impressions: 0, clicks: 0, spend: 0, dbCount: 0, purchases: 0, unconfirmed: 0, revenue: 0 });
    }
    async function recordValidation(tenantId, advertiserId, channel, since, until, sourceRows, storedRows, sourceLabel, accountId = '') {
      const source = aggregateMetricRows(sourceRows);
      const stored = aggregateMetricRows(storedRows);
      const delta = Object.fromEntries(Object.keys(source).map(k => [k, metricNumber(stored[k]) - metricNumber(source[k])]));
      const tolerance = (key) => key === 'spend' || key === 'revenue' ? 1 : 0;
      const ok = Object.keys(delta).every(k => Math.abs(delta[k]) <= tolerance(k));
      try {
        await pgQueryWithRetry(
          `INSERT INTO sync_validation_logs (tenant_id, advertiser_id, channel, date_from, date_to, source_label, source_totals, stored_totals, delta, ok, account_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [tenantId, advertiserId, channel, since || null, until || null, sourceLabel, JSON.stringify(source), JSON.stringify(stored), JSON.stringify(delta), ok, accountId || null]
        );
        console.log(`[Sync 검증 로그 저장] ${channel} advertiser=${advertiserId} ${since}~${until} ok=${ok}`);
      } catch (error) {
        // 검증 로그 저장이 실패해도 동기화 자체는 계속되도록 하되, 원인이 보이도록 반드시 남깁니다.
        console.error(`[Sync 검증 로그 저장 실패] ${channel} advertiser=${advertiserId}:`, error?.message || error);
      }
      return { ok, source, stored, delta };
    }

/** 동기화 성공/실패 결과를 해당 광고주·매체 연결 정보에 기록합니다 - '데이터 수집 현황' 화면이 이 값을 읽습니다. */
async function recordSyncResult(tenantId, advertiserId, channel, { ok, count, error, note }) {
  // 장기 수집의 마지막 bookkeeping 단계입니다. 여기서 일시적인 DB connection timeout 한 번 때문에
  // 앞에서 정상 저장된 6개월치 전체를 '동기화 실패'로 오판하지 않도록 일반 저장보다 더 넉넉하게 재시도합니다.
  await pgQueryWithRetry(
    `UPDATE media_accounts SET last_synced_at = now(),
       last_row_count = CASE WHEN $4 THEN $5 ELSE last_row_count END,
       last_sync_error = CASE WHEN $4 THEN NULL ELSE $6 END
     WHERE advertiser_id = $1 AND channel = $2 AND tenant_id = $3`,
    [advertiserId, channel, tenantId, ok, count ?? 0, error || '알 수 없는 오류'],
    { maxAttempts: 6, label: `sync result ${channel}/${advertiserId}` }
  );
  const advRes = await pgQueryWithRetry(
    `SELECT name FROM advertisers WHERE id = $1`,
    [advertiserId],
    { maxAttempts: 4, label: `sync advertiser lookup ${advertiserId}` }
  );
  const advertiserName = advRes.rows[0]?.name || advertiserId;
  // note: 전체는 성공(ok=true)이지만 일부 구간만 실패한 경우의 상세 내역입니다. 상태 표시(성공/실패)
  // 자체는 건드리지 않고(대부분 성공한 걸 실패로 잘못 보여주지 않기 위해), 감사 로그에만 남깁니다.
  addLog({ action: ok ? 'sync_success' : 'sync_failed', advertiserId, advertiserName, channel, count: count ?? 0, error: ok ? null : (error || '알 수 없는 오류'), note: note || null });
}

function scheduleSyncResultRetry(tenantId, advertiserId, channel, result) {
  const timer = setTimeout(() => {
    recordSyncResult(tenantId, advertiserId, channel, result)
      .then(() => console.log(`[동기화 상태 후속 기록 성공] ${channel} advertiser=${advertiserId}`))
      .catch(error => console.error(`[동기화 상태 후속 기록 실패] ${channel} advertiser=${advertiserId}:`, error?.message || error));
  }, 15_000);
  if (typeof timer.unref === 'function') timer.unref();
}

    /** 동기화(백엔드 내부용)에서만 사용합니다 - 실제 API 호출을 위해 복호화된 값을 반환합니다. 프론트로는 절대 내려보내지 않습니다. */
    // ── AI 분석 지침 (관리자 커스텀 프롬프트) ───────────────────────────────
    if (req.method === 'GET' && pathname === '/api/ai-guidelines') {
      const tenantId = await getCurrentTenantId();
      if (!tenantId) return sendJson(res, 500, { error: '테넌트를 확인할 수 없습니다.' });
      const r = await pgPool.query(`SELECT ai_guidelines FROM tenants WHERE id=$1`, [tenantId]);
      // 저장된 지침이 없으면 빈 객체 반환 (기본값은 프론트에서 처리)
      return sendJson(res, 200, r.rows[0]?.ai_guidelines || null);
    }
    if (req.method === 'PUT' && pathname === '/api/ai-guidelines') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      if (denyUnlessPermitted(res, requester, 'settings.manage')) return true;
      const body = await readJson(req);
      // customRules: string[] — AI에게 추가로 전달할 분석 규칙
      // campaignTypeRules: Record<string, string> — 캠페인 유형별 분석 기준
      const guidelines = {
        customRules: Array.isArray(body.customRules) ? body.customRules.map(r => String(r).slice(0, 500)).filter(Boolean) : [],
        campaignTypeRules: body.campaignTypeRules && typeof body.campaignTypeRules === 'object' ? Object.fromEntries(Object.entries(body.campaignTypeRules).map(([k,v]) => [String(k).slice(0,100), String(v).slice(0,2000)])) : {},
        updatedAt: new Date().toISOString(),
      };
      await pgPool.query(`UPDATE tenants SET ai_guidelines=$1 WHERE id=$2`, [JSON.stringify(guidelines), tenantId]);
      return sendJson(res, 200, guidelines);
    }

    // ── 보고서 관리 > 지표·매체 관리 (회사 공통) ─────────────────────────────
    // 지표 표시명 바꾸기, 직접 만든 지표, 직접 추가한 매체 목록을 회사(테넌트) 단위로 저장합니다.
    // 보기는 로그인한 사람 누구나, 저장은 설정 또는 광고주 관리 권한이 있는 직원만 할 수 있습니다.
    if (pathname === '/api/report-metric-catalog' && (req.method === 'GET' || req.method === 'PUT')) {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!pgPool) return sendJson(res, 503, { error: 'DB가 연결되지 않았습니다.' });
      const tenantId = await getCurrentTenantId();
      if (!tenantId) return sendJson(res, 500, { error: '테넌트를 확인할 수 없습니다.' });
      const canEdit = hasPermission(requester, 'settings.manage') || hasPermission(requester, 'advertisers.manage');
      if (req.method === 'GET') {
        const r = await pgPool.query(`SELECT report_metric_catalog FROM tenants WHERE id=$1`, [tenantId]);
        return sendJson(res, 200, { catalog: r.rows[0]?.report_metric_catalog || null, canEdit });
      }
      if (!canEdit) return sendJson(res, 403, { error: '지표·매체 목록을 바꿀 권한이 없습니다.' });
      const body = await readJson(req);
      const catalog = normalizeReportMetricCatalog(body);
      catalog.updatedAt = new Date().toISOString();
      catalog.updatedBy = requester.name || requester.email || '';
      await pgPool.query(`UPDATE tenants SET report_metric_catalog=$1 WHERE id=$2`, [JSON.stringify(catalog), tenantId]);
      return sendJson(res, 200, { catalog, canEdit });
    }

    if (req.method === 'GET' && pathname === '/api/integrations/auto-sync-status') {
      // 서버 메모리(autoSyncStatus)는 배포 등으로 서버가 재시작되면 사라지므로, DB에 저장된
      // 이력을 우선 사용합니다. DB 조회가 안 되는 경우에만 메모리 값을 fallback으로 씁니다.
      let lastRunAt = autoSyncStatus.lastRunAt;
      let lastResult = autoSyncStatus.lastResult;
      if (pgPool) {
        try {
          const tenantId = await getCurrentTenantId();
          const r = await pgPool.query(`SELECT auto_sync_last_run_at, auto_sync_last_result FROM tenants WHERE id=$1`, [tenantId]);
          if (r.rows[0]?.auto_sync_last_run_at) {
            lastRunAt = r.rows[0].auto_sync_last_run_at;
            lastResult = r.rows[0].auto_sync_last_result;
          }
        } catch { /* DB 조회 실패 시 메모리 값을 그대로 사용합니다. */ }
      }
      return sendJson(res, 200, {
        enabled: Boolean(pgPool),
        hoursKst: AUTO_SYNC_HOURS_KST,
        lastRunAt,
        lastResult,
        // 오늘 숫자 새로고침(8~23시 :20·:50). 마지막 실행 시각은 서버 메모리에만 있어서 재시작 직후에는 null입니다.
        today: {
          minutes: TODAY_SYNC_MINUTES,
          firstHour: TODAY_SYNC_FIRST_HOUR_KST,
          lastHour: TODAY_SYNC_LAST_HOUR_KST,
          lastRunAt: todaySyncLastRunAt.get('*') ? new Date(todaySyncLastRunAt.get('*')).toISOString() : null,
        },
      });
    }

    // ── 캠페인 관리 "동기화" 버튼: 오늘(한국시간) 캠페인 성과만 매체에서 바로 가져오기 ──────────
    // 자동 동기화가 하루 2번(9시·18시)으로 줄어서, 그 사이에는 캠페인 관리 화면 숫자가 아침 9시 값에
    // 멈춰 있었습니다(예전 "동기화" 버튼은 캠페인 목록·상태만 다시 불러오고 성과는 DB를 그대로 읽었음).
    // Neon 전송량을 아끼기 위해 전체 동기화(최근 3일 · 계정/캠페인/소재/키워드 · 검증 재조회)가 아니라
    // "오늘 하루 · 계정+캠페인 레벨"만 요청한 광고주에 한해 가져와 덮어씁니다. DB는 쓰기만 하고 다시 읽지 않습니다.
    if (req.method === 'POST' && pathname === '/api/campaigns/sync-today') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const body = await readJson(req);
      const tenantId = await getCurrentTenantId();
      const lockKey = `${tenantId}|${requester.id || requester.email || ''}`;
      if (activeTodaySyncs.has(lockKey)) return sendJson(res, 409, { error: '이미 오늘 데이터를 불러오는 중입니다. 잠시 후 다시 눌러 주세요.' });
      const requestedIds = Array.isArray(body.advertiserIds) ? [...new Set(body.advertiserIds.map(id => cleanText(String(id || ''), 120)).filter(Boolean))].slice(0, 60) : [];
      const allowedIds = requestedIds.filter(id => canAccessAdvertiser(requester, id));
      const channelFilter = ['meta', 'naver', 'google'].includes(body.channel) ? [body.channel] : ['meta', 'naver', 'google'];
      // campaignId가 오면(광고세트 화면의 새로고침) 그 캠페인 하나의 세트(광고그룹) 성과까지 오늘치로 가져옵니다.
      // 세트 화면은 소재 테이블(creative_daily_metrics)을 세트별로 합산해 보여주므로 소재 레벨을 그 캠페인만 받아 덮어씁니다.
      const scopeCampaignId = cleanText(String(body.campaignId || ''), 120);
      if (scopeCampaignId && (requestedIds.length !== 1 || channelFilter.length !== 1)) return sendJson(res, 400, { error: 'campaignId를 줄 때는 advertiserIds 1개와 channel이 필요합니다.' });
      // 홈 "새로고침" 버튼(cooldown: true)은 광고주별로 5분에 한 번만 매체를 부릅니다. 캠페인 관리 버튼은 예전 그대로입니다.
      if (body.cooldown === true) {
        const keys = requestedIds.length ? allowedIds : ['*'];
        const lastRun = Math.max(0, ...keys.map(k => todaySyncLastRunAt.get(k) || 0), keys.includes('*') ? 0 : (todaySyncLastRunAt.get('*') || 0));
        const remainingMs = cooldownRemainingMs(lastRun || NaN);
        if (remainingMs > 0) {
          const retryAfterSec = Math.ceil(remainingMs / 1000);
          return sendJson(res, 429, { error: `방금 최신 숫자를 받았어요. ${Math.ceil(retryAfterSec / 60)}분 뒤에 다시 눌러 주세요.`, retryAfterSec, lastRunAt: new Date(lastRun).toISOString() });
        }
      }
      const accRes = await pgPool.query(
        `SELECT m.advertiser_id, m.channel, m.account_id, m.extra_account_ids, m.api_key_encrypted, m.secret_key_encrypted, a.name AS advertiser_name
           FROM media_accounts m JOIN advertisers a ON a.id = m.advertiser_id
          WHERE m.tenant_id=$1 AND m.status='connected' AND m.channel = ANY($2::text[])
            AND ($3::text[] IS NULL OR m.advertiser_id::text = ANY($3::text[]))`,
        [tenantId, channelFilter, requestedIds.length ? allowedIds : null]
      );
      const accounts = accRes.rows.filter(r => r.account_id && canAccessAdvertiser(requester, String(r.advertiser_id)));
      // 화면의 "오늘"은 한국 날짜 기준입니다(서버는 UTC라 새벽 0~9시에는 날짜가 하루 어긋나므로 직접 계산).
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const synced = []; const failed = []; const skipped = [];
      activeTodaySyncs.add(lockKey);
      try {
        await mapWithConcurrency(accounts, 3, async acc => {
          const advertiserId = acc.advertiser_id; const channel = acc.channel;
          const label = `${acc.advertiser_name} ${channel === 'meta' ? 'Meta' : channel === 'naver' ? '네이버' : 'Google'}`;
          try {
            await withTimeout((async () => {
              if (channel === 'meta') {
                if (!metaConfigured()) { skipped.push(label); return; }
                // 광고계정이 여러 개면 계정마다 오늘치를 읽어 계정 레벨은 날짜별로 더하고 캠페인 행은 이어 붙입니다.
                const metaIds = accountIdsOfRow(acc);
                const parts = await metaForEachAccount(metaIds, accId => Promise.all([
                  metaFetchInsights(accId, today, today),
                  metaFetchCampaignInsights(accId, today, today),
                ]));
                const accountRows = parts.length > 1 ? mergeDailyRowsByDate(parts.map(p => p[0])) : parts[0][0];
                const campaignRows = parts.flatMap(p => p[1]);
                await upsertDailyMetrics(tenantId, advertiserId, channel, accountRows);
                await upsertCampaignDailyMetrics(tenantId, advertiserId, channel, campaignRows);
                let ads = 0, adSpend = 0;
                if (scopeCampaignId) {
                  // 세트 화면 새로고침: 그 캠페인이 들어 있는 계정만 소재를 읽습니다(모르면 전부).
                  const owner = parts.length > 1 ? metaIds.filter((_, i) => parts[i][1].some(r => String(r.campaignId) === scopeCampaignId)) : metaIds;
                  const adRows = (await metaForEachAccount(owner.length ? owner : metaIds, accId => metaFetchAdInsights(accId, today, today))).flat().filter(r => String(r.campaignId) === scopeCampaignId);
                  await upsertCreativeMetricsOnly(tenantId, advertiserId, channel, adRows); ads = adRows.length; adSpend = Math.round(adRows.reduce((t, r) => t + (Number(r.spend) || 0), 0));
                }
                const sumSpend = (list) => Math.round(list.reduce((t, r) => t + (Number(r.spend) || 0), 0));
                const scopedCampaignSpend = scopeCampaignId ? sumSpend(campaignRows.filter(r => String(r.campaignId) === scopeCampaignId)) : undefined;
                if (scopeCampaignId) console.log(`[오늘 동기화·세트] ${label} campaign=${scopeCampaignId} date=${today} 캠페인 오늘 소진=${scopedCampaignSpend} 소재행=${ads} 소재 소진합=${adSpend}`);
                synced.push({ label, campaigns: campaignRows.length, ads, adSpend, campaignSpend: scopedCampaignSpend });
              } else if (channel === 'google') {
                if (!googleAdsConfigured()) { skipped.push(label); return; }
                const customerId = normalizeGoogleCustomerId(acc.account_id);
                const accountRows = await googleAdsFetchLevelDaily(customerId, today, today, 'account');
                const campaignRows = await googleAdsFetchLevelDaily(customerId, today, today, 'campaign');
                await upsertDailyMetrics(tenantId, advertiserId, channel, accountRows);
                await upsertCampaignDailyMetrics(tenantId, advertiserId, channel, campaignRows);
                let ads = 0, adSpend = 0;
                if (scopeCampaignId) {
                  const adRows = (await googleAdsFetchLevelDaily(customerId, today, today, 'ad')).filter(r => String(r.campaignId) === scopeCampaignId);
                  await upsertCreativeMetricsOnly(tenantId, advertiserId, channel, adRows); ads = adRows.length; adSpend = Math.round(adRows.reduce((t, r) => t + (Number(r.spend) || 0), 0));
                }
                const sumSpend = (list) => Math.round(list.reduce((t, r) => t + (Number(r.spend) || 0), 0));
                const scopedCampaignSpend = scopeCampaignId ? sumSpend(campaignRows.filter(r => String(r.campaignId) === scopeCampaignId)) : undefined;
                if (scopeCampaignId) console.log(`[오늘 동기화·세트] ${label} campaign=${scopeCampaignId} date=${today} 캠페인 오늘 소진=${scopedCampaignSpend} 소재행=${ads} 소재 소진합=${adSpend}`);
                synced.push({ label, campaigns: campaignRows.length, ads, adSpend, campaignSpend: scopedCampaignSpend });
              } else if (channel === 'naver') {
                const apiKey = decryptSecret(acc.api_key_encrypted), secretKey = decryptSecret(acc.secret_key_encrypted);
                if (!apiKey || !secretKey) { skipped.push(label); return; }
                // 90일 초과 대형 백그라운드 수집이 돌고 있으면 메모리 보호를 위해 네이버는 건너뜁니다(기존 동기화와 같은 규칙).
                if (activeBackgroundSyncs.size > 0) { skipped.push(`${label}(대형 수집 진행 중)`); return; }
                const credentials = { customerId: acc.account_id, apiKey, secretKey };
                const campaignRows = await naverFetchCampaignDailyMetrics(credentials, today, today);
                await upsertCampaignDailyMetrics(tenantId, advertiserId, channel, campaignRows);
                await upsertDailyMetrics(tenantId, advertiserId, channel, aggregateDailyFromDetailed(campaignRows));
                let ads = 0, adSpend = 0;
                if (scopeCampaignId) {
                  const adRows = await naverFetchCampaignAdDailyMetrics(credentials, scopeCampaignId, today, today);
                  await upsertCreativeMetricsOnly(tenantId, advertiserId, channel, adRows); ads = adRows.length; adSpend = Math.round(adRows.reduce((t, r) => t + (Number(r.spend) || 0), 0));
                }
                const sumSpend = (list) => Math.round(list.reduce((t, r) => t + (Number(r.spend) || 0), 0));
                const scopedCampaignSpend = scopeCampaignId ? sumSpend(campaignRows.filter(r => String(r.campaignId) === scopeCampaignId)) : undefined;
                if (scopeCampaignId) console.log(`[오늘 동기화·세트] ${label} campaign=${scopeCampaignId} date=${today} 캠페인 오늘 소진=${scopedCampaignSpend} 소재행=${ads} 소재 소진합=${adSpend}`);
                synced.push({ label, campaigns: campaignRows.length, ads, adSpend, campaignSpend: scopedCampaignSpend });
              }
            })(), 60_000, label);
            // 오늘치 동기화에 성공한 계정은 '마지막 동기화' 시각도 지금으로 갱신합니다(대시보드 배지가 이 값을 읽음).
            // 행 개수(last_row_count)는 전체 기간 동기화 결과라 건드리지 않습니다.
            if (synced.some(s => s.label === label)) {
              await pgPool.query(`UPDATE media_accounts SET last_synced_at = now() WHERE tenant_id=$1 AND advertiser_id=$2 AND channel=$3`, [tenantId, advertiserId, channel])
                .catch(err => console.error(`[오늘 동기화] ${label} 동기화 시각 기록 실패:`, err?.message || err));
            }
          } catch (error) {
            failed.push({ label, error: error instanceof Error ? error.message : String(error) });
            console.error(`[오늘 동기화 실패] ${label}:`, error?.message || error);
          }
        });
      } finally {
        activeTodaySyncs.delete(lockKey);
      }
      if (!scopeCampaignId) {
        const doneAt = Date.now();
        for (const id of new Set(accounts.map(a => String(a.advertiser_id)))) todaySyncLastRunAt.set(id, doneAt);
        if (!requestedIds.length) todaySyncLastRunAt.set('*', doneAt);
      }
      console.log(`[오늘 동기화] ${today} 계정 ${accounts.length}개 - 성공 ${synced.length}, 실패 ${failed.length}, 건너뜀 ${skipped.length}${body.source === 'scheduled' ? ' (30분 자동 갱신)' : ''}`);
      return sendJson(res, 200, { ok: failed.length === 0, date: today, total: accounts.length, synced, failed, skipped, syncedAt: new Date().toISOString() });
    }

    if (req.method === 'POST' && pathname === '/api/integrations/sync') {
      const body = await readJson(req);
      const advertiserId = cleanText(body.advertiserId || '', 120);
      const channel = cleanText(body.channel || '', 40);
      // Meta는 최대 37개월(공식 한도)까지, 네이버는 실제 데이터 보존 한계인 최대 24개월(730일)까지만 지원됩니다.
      // (네이버는 저희 쪽 제한이 아니라 네이버 서버 자체가 그 이상 데이터를 보관하지 않습니다.)
      const maxDays = channel === 'naver' ? 730 : channel === 'google' ? 1095 : channel === 'kakao' ? 365 : 1110;
      // days=0은 '어제' 전용 특수값입니다(오늘 포함 최근 N일로는 "어제 하루만"을 표현할 수 없어서 별도 처리).
      const isYesterdayOnly = Number(body.days) === 0;
      const days = isYesterdayOnly ? 1 : Math.min(Math.max(Number(body.days || 90), 1), maxDays);
      if (!advertiserId || !channel) return sendJson(res, 400, { error: 'advertiserId, channel이 필요합니다.' });
      if (!canAccessAdvertiser(req.requester, advertiserId)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });

      const tenantId = await getCurrentTenantId();
      const [advertiser] = await pgFetchAdvertisers(tenantId, advertiserId);
      if (!advertiser) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      const account = await pgGetMediaAccountForSync(tenantId, advertiserId, channel);
      if (!account || account.status !== 'connected' || !account.account_id) return sendJson(res, 400, { error: `${channel} 계정이 연결되어 있지 않습니다.` });

      if (channel === 'meta') {
        if (!metaConfigured()) return sendJson(res, 400, { error: 'META_ACCESS_TOKEN이 설정되지 않았습니다.' });
        try {
          const until = isYesterdayOnly ? (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })() : new Date().toISOString().slice(0, 10);
          const sinceDate = isYesterdayOnly ? new Date(`${until}T00:00:00`) : (() => { const d = new Date(); d.setDate(d.getDate() - Math.max(0, days - 1)); return d; })();
          const since = sinceDate.toISOString().slice(0, 10);
          // 소재별(ad) 일별 데이터는 광고 개수가 많으면 데이터량이 매우 커지므로, 아주 긴 기간을 요청해도
          // 최근 90일까지만 세부 수집합니다. 계정/캠페인 단위 추이는 요청한 전체 기간(최대 37개월) 그대로 수집됩니다.
          const adSinceDate = isYesterdayOnly ? new Date(`${until}T00:00:00`) : (() => { const d = new Date(); d.setDate(d.getDate() - Math.min(89, days - 1)); return d; })();
          const adSince = adSinceDate.toISOString().slice(0, 10);
          // 광고계정이 여러 개인 광고주(예: 서울우리아이치과)는 계정마다 읽어서 합칩니다.
          // 계정 레벨 일별 성과는 날짜별로 더하고, 캠페인·소재 행은 이어 붙입니다(ID가 계정마다 달라 겹치지 않음).
          const metaIds = account.account_ids?.length ? account.account_ids : [account.account_id];
          const perAccount = await metaForEachAccount(metaIds, async accId => {
            const [accRows, campRows, adRowsOne] = await Promise.all([
              metaFetchInsights(accId, since, until),
              metaFetchCampaignInsights(accId, since, until),
              metaFetchAdInsights(accId, adSince, until),
            ]);
            return { accId, accountRows: accRows, campaignRows: campRows, adRows: adRowsOne };
          });
          const accountRows = perAccount.length > 1 ? mergeDailyRowsByDate(perAccount.map(p => p.accountRows)) : perAccount[0].accountRows;
          const campaignRows = perAccount.flatMap(p => p.campaignRows);
          const adRows = perAccount.flatMap(p => p.adRows);
          // '통합 홈' 등 계정 전체 화면은, 캠페인별로 따로 가져와서 다시 합산한 값이 아니라
          // Meta가 계정 레벨에서 직접 집계해 내려주는 accountRows를 그대로 저장합니다.
          // 매체(광고관리자 등)가 레벨(계정/캠페인)마다 내부적으로 조금씩 다르게 집계할 수 있어,
          // 캠페인 합산본을 저장하면 광고관리자에서 보는 계정 전체 숫자와 어긋날 수 있기 때문입니다.
          const dailyRows = accountRows;
          await upsertDailyMetrics(tenantId, advertiserId, channel, dailyRows);
          await upsertCampaignDailyMetrics(tenantId, advertiserId, channel, campaignRows);
          if (adRows.length) {
            const thumbnails = {};
            for (const p of perAccount) {
              if (!p.adRows.length) continue;
              Object.assign(thumbnails, await metaFetchAdCreativeThumbnails([...new Set(p.adRows.map(r => r.adId))], p.accId).catch(err => { console.error('[meta-creative 전체 실패]', p.accId, err?.message || err); return {}; }));
            }
            const enrichedAdRows = adRows.map(r => ({ ...r, ...(thumbnails[r.adId] || {}) }));
            await upsertCreativeDailyMetrics(tenantId, advertiserId, channel, enrichedAdRows);
          }
          // 캠페인·광고세트·소재의 지금 현재 ON/OFF 상태도 함께 가져와 저장합니다(성과와는
          // 별개의 조회입니다). 실패해도 메인 성과 동기화 자체는 그대로 성공 처리합니다.
          try {
            const statusParts = await metaForEachAccount(metaIds, accId => Promise.all([
              metaFetchEntityStatuses(accId, 'campaign'),
              metaFetchEntityStatuses(accId, 'adset'),
              metaFetchEntityStatuses(accId, 'ad'),
            ]));
            const campaignStatuses = statusParts.flatMap(p => p[0] || []);
            const adsetStatuses = statusParts.flatMap(p => p[1] || []);
            const creativeStatuses = statusParts.flatMap(p => p[2] || []);
            await upsertEntityStatuses(tenantId, advertiserId, channel, { campaign: campaignStatuses, adset: adsetStatuses, creative: creativeStatuses });
          } catch (statusError) {
            console.error('[meta-entity-status] 상태 동기화 실패(성과 동기화는 정상 완료됨):', statusError?.message || statusError);
          }
          // 진단용: 캠페인 레벨을 합산한 값이 계정 레벨 원천과 얼마나 다른지 기록합니다(저장 기준은 위에서 이미 계정 레벨로 확정).
          const validation = await recordValidation(tenantId, advertiserId, channel, since, until, accountRows, campaignRows, metaIds.length > 1 ? `Meta 계정 레벨 원천 ${metaIds.length}개 합산(저장 기준) vs 캠페인 합산(진단용)` : 'Meta 계정 레벨 원천(저장 기준) vs 캠페인 합산(진단용)', metaIds.map(bareMetaAccountId).join(','));
          await recordSyncResult(tenantId, advertiserId, channel, { ok: true, count: dailyRows.length });
          return sendJson(res, 200, { ok: true, channel, count: dailyRows.length, campaignCount: campaignRows.length, creativeCount: adRows.length, accountCount: metaIds.length, since, until, validation });
        } catch (error) {
          const msg = error instanceof Error ? error.message : 'Meta API 호출에 실패했습니다.';
          await recordSyncResult(tenantId, advertiserId, channel, { ok: false, error: msg });
          return sendJson(res, 502, { error: msg });
        }
      }

      if (channel === 'naver') {
        if (!account.api_key || !account.secret_key) return sendJson(res, 400, { error: '네이버 API Key/Secret Key가 저장되어 있지 않습니다.' });
        const syncKey = `${advertiserId}|naver`;
        if (activeBackgroundSyncs.has(syncKey)) {
          const active = activeBackgroundSyncs.get(syncKey);
          return sendJson(res, 409, { error: `이미 ${active.days}일치 수집이 백그라운드에서 진행 중입니다. '데이터 수집 현황'에서 완료를 확인한 뒤 다시 시도하세요.` });
        }
        // (중요) 90일 초과 백그라운드 동기화는 광고주별로는 중복 방지가 되어 있었지만,
        // '서로 다른' 광고주끼리는 동시에 여러 건이 겹쳐서 돌 수 있었습니다. 이 경우 여러
        // 대형 동기화가 같은 서버 프로세스의 메모리(힙)를 나눠 쓰게 되어, 개별로는 안전한
        // 용량이어도 합쳐지면 메모리 안전 한계를 넘겨 실패하는 사고가 있었습니다(실제 발생 -
        // 완도군수산 진행 중에 다시마전복수산 동기화가 겹쳐 실패). 그래서 90일 초과 백그라운드
        // 동기화는 전체를 통틀어 한 번에 하나만 실행되도록 제한합니다.
        //
        // (2026-08-31 추가) 이 제한은 90일 초과 요청끼리만 서로 막았는데, 매일 정해진 시각(당시 7·9·14·17·19시, 현재 9·18시)에
        // 자동 실행되는 '자동 동기화'(광고주별 최근 3일치, 90일 이하라 이 제한을 안 탐)가
        // 마침 대형 백그라운드 동기화와 같은 시간에 겹치면, 짧은 동기화 여러 건이 같은 서버
        // 프로세스 메모리를 추가로 나눠 쓰면서 대형 동기화가 시작하자마자 이미 메모리가 높은
        // 상태였던 사고가 있었습니다. 그래서 대형(90일 초과) 백그라운드 동기화가 하나라도
        // 진행 중이면, 자동 동기화를 포함한 다른 모든 네이버 동기화 요청을 일시적으로
        // 대기시켜(실패 처리) 메모리를 독점적으로 쓸 수 있게 합니다.
        if (activeBackgroundSyncs.size > 0) {
          const [[otherKey, otherInfo]] = activeBackgroundSyncs.entries();
          if (otherKey !== syncKey || days > 90) {
            const otherAdvertiserId = otherKey.split('|')[0];
            return sendJson(res, 409, { error: `다른 광고주(${otherAdvertiserId})의 대형 수집(${otherInfo.days}일치)이 진행 중이라 메모리 확보를 위해 이번 요청은 건너뜁니다. 그 동기화가 끝난 뒤 자동으로 다시 시도됩니다.` });
          }
        }
        // 이 광고주처럼 키워드 2,000개 + 소재 수백 개를 항목별로 조회하는 계정은 90일 초과 시
        // 네이버 API 호출이 1만 회를 넘어 수십 분이 걸립니다. HTTP 요청은 그 전에 프록시/브라우저가
        // 끊어버리므로("90일 이상 동기화 실패"의 원인), 긴 수집은 백그라운드로 돌리고 즉시 응답합니다.
        const credentials = { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
        /**
         * 한 구간(최대 90일)을 수집해 저장합니다.
         * (중요) 90일 초과 요청을 통짜로 처리하면 키워드 2,000개 × 396일 같은 계정에서
         * 수백만 행이 메모리에 쌓여 서버가 OOM(heap out of memory)으로 죽습니다(실제 발생).
         * 그래서 긴 기간은 구간별로 "수집 → 저장 → 메모리 해제"를 반복합니다.
         */
        // 다음번에 또 OOM이 나더라도 어느 단계에서 메모리가 늘었는지 바로 보이도록,
        // 무거운 단계마다 힙 사용량을 찍습니다(수십 바이트 수준의 오버헤드라 상시 켜둬도 무방).
        const logHeap = (label) => {
          // 캠페인/소재/키워드 각 단계가 끝날 때마다 먼저 강제로 정리한 뒤 측정합니다.
          // 이렇게 안 하면 방금 끝난 단계의 회수 가능한 가비지가 아직 안 치워진 채로
          // 측정되어, 실제로는 여유가 있는데도 안전장치가 조기에 발동하거나(오탐),
          // 다음 단계로 넘어가면서 불필요하게 메모리가 계속 누적되어 보입니다.
          if (global.gc) global.gc();
          const m = process.memoryUsage();
          console.log(`[메모리] ${label} - heapUsed=${(m.heapUsed / 1048576).toFixed(0)}MB rss=${(m.rss / 1048576).toFixed(0)}MB`);
          assertMemorySafe(label);
        };
        const syncNaverRange = async (since, until, isLastSegment, detailFloor) => {
          // 계정/캠페인은 전체 요청 기간을 수집하지만, 긴 백필에서 소재/키워드까지 수백 일을
          // 반복 조회하면 커머스 대형 계정은 API 호출 수가 폭증해 실패합니다.
          // detailFloor 이전 구간은 세부 수집을 건너뛰고, 겹치는 구간은 detailFloor부터만 수집합니다.
          const detailSince = detailFloor && until >= detailFloor ? (since < detailFloor ? detailFloor : since) : null;
          // 캠페인/소재/키워드를 동시에(Promise.all) 요청하면 네이버 API 호출이 한꺼번에 몰려서
          // 키워드처럼 단계가 많은(캠페인→광고그룹→키워드→통계) 항목이 조용히 비어버리는 경우가 있어,
          // 순서대로 하나씩 처리합니다.
          logHeap(`구간 ${since}~${until} 시작`);
          const campaignRows = await naverFetchCampaignDailyMetrics(credentials, since, until);
          logHeap(`캠페인 ${campaignRows.length}행 수집 후`);
          const creativeRows = detailSince ? await naverFetchCreativeDailyMetrics(credentials, detailSince, until) : [];
          logHeap(detailSince ? `소재 ${creativeRows.length}행 수집 후` : `소재 수집 생략(장기 백필 세부 보존구간 이전)`);
          // 네이버 키워드는 키워드마다 통계를 따로 불러 가장 무거운 단계라, 자동 동기화에서는 하루 한 번만 받습니다.
          // 오늘 이미 받은 계정은 건너뛰고, 아침 회차가 실패한 계정은 다음 회차에서 받습니다(화면의 동기화 버튼은 늘 받습니다).
          const skipKeywords = Boolean(detailSince) && body.skipFreshKeywords === true && await naverKeywordsCollectedToday(tenantId, advertiserId);
          const keywordRows = detailSince && !skipKeywords ? await naverFetchKeywordDailyMetrics(credentials, detailSince, until) : [];
          logHeap(skipKeywords ? '키워드 수집 생략(오늘 이미 받음)' : detailSince ? `키워드 ${keywordRows.length}행 수집 후` : `키워드 수집 생략(장기 백필 세부 보존구간 이전)`);

          // 네이버가 전환 유형(purchase/add_to_cart/...)을 직접 분류해주는 상세 리포트를 가져와서,
          // /stats 기반 '추정치'(전체 전환 - 구매 등)를 정확한 실제값으로 덮어씁니다.
          // (2026-08-31) 이 리포트는 하루당 1건씩 API를 호출해야 해서 비용이 큽니다. 그래서
          // "/stats 세부 필드(장바구니 등) 조회가 이미 정상 작동하는 계정"은 실시간 분리가
          // 이미 정확하므로 예전처럼 최근 구간에서만 가볍게 보정하고, "/stats 세부 필드
          // 조회가 안 되는 것으로 확인된 계정"만 전체 기간에 이 무거운 리포트 방식을
          // 적용합니다. 처음엔 모든 계정에 전체 기간 적용을 시도했는데, 원래도 소재/키워드가
          // 많아 무거운 계정에 이중으로 부담이 겹쳐 메모리 안전장치가 더 자주 발동하는
          // 부작용이 있었습니다 - 필요한 계정에만 비용을 쓰도록 좁힙니다.
          const funnelCacheEntry = naverFunnelSupportCache.get(credentials.customerId);
          const funnelSplitWorks = Boolean(funnelCacheEntry?.result?.definitive &&
            (funnelCacheEntry.result.addToCart || funnelCacheEntry.result.completeRegistration || funnelCacheEntry.result.initiateCheckout));
          const needsFullRangeReport = !funnelSplitWorks; // 확인이 안 됐거나(아직 모름) 미지원으로 확인된 경우 모두 안전하게 리포트로 보정
          if (needsFullRangeReport || isLastSegment) try {
            const reportSince = needsFullRangeReport ? since : undefined; // 분류 보정은 캠페인 전체 구간 기준; 세부 수집 생략 여부와 분리합니다.
            const effectiveReportSince = reportSince || (() => { const d = new Date(`${until}T00:00:00`); d.setDate(d.getDate() - 6); const bounded = d.toISOString().slice(0, 10); return bounded < since ? since : bounded; })();
            const reportResult = await naverFetchDailyMetricsViaReport(credentials, effectiveReportSince, until, {
              campaignIds: new Set(campaignRows.map(r => r.campaignId).filter(Boolean)),
              adIds: new Set(creativeRows.map(r => r.adId).filter(Boolean)),
              keywordIds: new Set(keywordRows.map(r => r.keywordId).filter(Boolean)),
            });
            const campaignDetail = reportResult.campaignRows || [];
            const creativeDetail = reportResult.creativeRows || [];
            const keywordDetail = reportResult.keywordRows || [];
            if (campaignDetail.length || creativeDetail.length || keywordDetail.length) {
              const CONV_FIELDS = ['dbCount', 'purchases', 'addToCart', 'completeRegistration', 'initiateCheckout', 'revenue', 'unconfirmed'];

              // 캠페인 레벨 리포트 집계만으로 날짜 안전성을 검증합니다. 소재/키워드 레벨까지 섞어
              // 합산하면 같은 전환이 레벨별로 중복 집계되어 검증값이 부풀 수 있습니다.
              const sumByDate = (rows2, f) => {
                const m = new Map();
                for (const r2 of rows2) m.set(r2.date, (m.get(r2.date) || 0) + (Number(r2[f]) || 0));
                return m;
              };
              const statsPurchByDate = sumByDate(campaignRows, 'purchases');
              const reportPurchByDate = sumByDate(campaignDetail, 'purchases');
              const coveredDates = new Set();
              const skippedDates = [];
              for (const d of new Set(campaignDetail.map(x => x.date))) {
                if ((statsPurchByDate.get(d) || 0) > 0 && (reportPurchByDate.get(d) || 0) === 0) skippedDates.push(d);
                else coveredDates.add(d);
              }
              if (skippedDates.length) console.error(`[naver-conversion-detail] ⚠️ 다음 날짜는 /stats 구매가 리포트 분류에서 사라져 덮어쓰지 않습니다: ${JSON.stringify(skippedDates)}`);

              const detailCampaignIds = new Set(campaignDetail.map(d => d.campaignId).filter(Boolean));
              const statsCampaignIds = new Set(campaignRows.map(r2 => r2.campaignId).filter(Boolean));
              const idOverlap = [...detailCampaignIds].some(id => statsCampaignIds.has(id));

              if (detailCampaignIds.size && statsCampaignIds.size && !idOverlap) {
                console.error(`[naver-conversion-detail] ⚠️ 덮어쓰기 건너뜀 - 리포트와 /stats의 캠페인 ID 형식이 일치하지 않습니다. 리포트 ID 예시=${JSON.stringify([...detailCampaignIds].slice(0, 3))} / stats ID 예시=${JSON.stringify([...statsCampaignIds].slice(0, 3))}. /stats 기반 값(purchaseCcnt 등)을 그대로 유지합니다.`);
              } else if (coveredDates.size) {
                const applyExact = (targetRows, idField, detailRows, detailIdField) => {
                  const exact = new Map();
                  for (const d of detailRows) {
                    if (!coveredDates.has(d.date)) continue;
                    const id = d[detailIdField];
                    if (!id) continue;
                    exact.set(`${d.date}|${id}`, d); // 리포트 함수에서 이미 date+id로 합산되어 있습니다.
                  }
                  let replaced = 0;
                  for (const row of targetRows) {
                    if (!coveredDates.has(row.date)) continue;
                    const hit = exact.get(`${row.date}|${row[idField]}`);
                    // 상세 리포트에 이 항목이 아예 없으면(예: "광고그룹 전체" 대체 항목처럼
                    // 리포트 개념 자체에 없는 파생 ID, 또는 리포트가 우연히 놓친 키워드),
                    // 실제 전환이 0건인 것으로 단정하지 않고 /stats 기반 기존 값을 그대로
                    // 둡니다 - 여기서 무조건 0으로 지웠던 게 실제 구매 전환이 화면에서
                    // 사라지던 버그의 원인이었습니다.
                    if (!hit) continue;
                    for (const f of CONV_FIELDS) row[f] = hit[f];
                    replaced++;
                  }
                  return replaced;
                };
                const c1 = applyExact(creativeRows, 'adId', creativeDetail, 'adId');
                const c2 = applyExact(keywordRows, 'keywordId', keywordDetail, 'keywordId');
                const c3 = applyExact(campaignRows, 'campaignId', campaignDetail, 'campaignId');
                console.log(`[naver-conversion-detail] 리포트 커버 날짜 ${[...coveredDates].sort().join(', ')}만 정확한 전환유형으로 교체 - 소재 ${c1}건, 키워드 ${c2}건, 캠페인 ${c3}건. 나머지 기간은 /stats 값 유지.`);
              }
            }
          } catch (error) {
            console.error('[naver-conversion-detail] 전환 상세 리포트를 가져오지 못해 기존 추정치를 그대로 사용합니다:', error?.message || error);
          }

          // 네이버는 Meta와 달리 "계정 레벨 전용" API가 따로 없습니다(naverFetchDailyMetrics도
          // 결국 캠페인 데이터를 다시 합산할 뿐이라, 별도로 부르면 네이버 API만 두 번 호출하는
          // 낭비였습니다). 그래서 네이버는 이미 가져온 campaignRows를 합산해 그대로 저장합니다.
          const dailyRows = aggregateDailyFromDetailed(campaignRows);
          await upsertDailyMetrics(tenantId, advertiserId, channel, dailyRows);
          await upsertCampaignDailyMetrics(tenantId, advertiserId, channel, campaignRows);
          if (creativeRows.length) await upsertCreativeDailyMetrics(tenantId, advertiserId, channel, creativeRows);
          if (keywordRows.length) await upsertKeywordDailyMetrics(tenantId, advertiserId, channel, keywordRows);

          // 캠페인·광고그룹(=광고세트)·소재·키워드의 지금 현재 ON/OFF 상태도 함께 가져와
          // 저장합니다. 네이버는 이미 마스터 데이터(userLock·status)를 갖고 있어서 별도
          // 통계 호출 없이 가볍게 처리됩니다. 실패해도 메인 성과 동기화는 그대로 성공 처리합니다.
          try {
            const statuses = await naverFetchEntityStatuses(credentials);
            await upsertEntityStatuses(tenantId, advertiserId, channel, statuses);
          } catch (statusError) {
            console.error('[naver-entity-status] 상태 동기화 실패(성과 동기화는 정상 완료됨):', statusError?.message || statusError);
          }

          // 진단용: 캠페인 레벨 합계와 소재 레벨 합계를 캠페인별로 대조해서, 소재 레벨에서
          // 어느 캠페인이 얼마나 누락되는지 확인합니다("소재 관리" 합계가 "통합 홈"과 다르다는
          // 문제의 원인 파악용).
          {
            const campaignTotals = new Map();
            for (const r of campaignRows) {
              const key = r.campaignId || r.campaignName;
              const cur = campaignTotals.get(key) || { name: r.campaignName, dbCount: 0, purchases: 0 };
              cur.dbCount += Number(r.dbCount || 0); cur.purchases += Number(r.purchases || 0);
              campaignTotals.set(key, cur);
            }
            const creativeTotals = new Map();
            for (const r of creativeRows) {
              const key = r.campaignId || r.campaignName;
              const cur = creativeTotals.get(key) || { dbCount: 0, purchases: 0, adCount: 0 };
              cur.dbCount += Number(r.dbCount || 0); cur.purchases += Number(r.purchases || 0); cur.adCount++;
              creativeTotals.set(key, cur);
            }
            for (const [key, camp] of campaignTotals) {
              if (camp.dbCount + camp.purchases === 0) continue;
              const creative = creativeTotals.get(key);
              const creativeTotal = creative ? creative.dbCount + creative.purchases : 0;
              const campTotal = camp.dbCount + camp.purchases;
              if (creativeTotal !== campTotal) {
                console.log(`[네이버 소재 커버리지 대조] 캠페인="${camp.name}" 캠페인레벨(DB${camp.dbCount}+구매${camp.purchases}=${campTotal}) vs 소재레벨 합계(${creative ? `DB${creative.dbCount}+구매${creative.purchases}=${creativeTotal}, 소재 ${creative.adCount}개` : '소재 데이터 없음'}) ${creativeTotal < campTotal ? '⚠️ 소재 레벨에서 누락됨' : ''}`);
              }
            }
          }

          // 네이버는 purchaseCcnt/purchaseConvAmt를 원천으로 삼아 저장한 뒤, 같은 기간의
          // daily_metrics를 다시 읽어 구매 전환이 DB 저장 과정에서 변형되지 않았는지 즉시 검증합니다.
          // 특히 purchases에 dbCount/ccnt가 섞이는 회귀가 생기면 여기서 validation.ok=false가 됩니다.
          const storedDailyRows = await readStoredDailyMetrics(tenantId, advertiserId, channel, since, until);
          const validation = await recordValidation(
            tenantId, advertiserId, channel, since, until,
            dailyRows, storedDailyRows,
            'Naver /stats purchaseCcnt 원천 vs HOWTOM daily_metrics 저장값',
            account.account_id,
          );
          if (!validation.ok) throw new Error(`네이버 원천 전환값과 HOWTOM 저장값이 일치하지 않습니다: ${JSON.stringify(validation.delta)}`);

          logHeap(`구간 ${since}~${until} 저장 완료`);
          return { count: dailyRows.length, campaignCount: campaignRows.length, creativeCount: creativeRows.length, keywordCount: keywordRows.length, validation };
        };

        const doNaverSync = async () => {
          const until = isYesterdayOnly ? (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })() : new Date().toISOString().slice(0, 10);
          const sinceDate = isYesterdayOnly ? new Date(`${until}T00:00:00`) : (() => { const d = new Date(); d.setDate(d.getDate() - Math.max(0, days - 1)); return d; })();
          const since = sinceDate.toISOString().slice(0, 10);
          // 먼저 가벼운 preflight로 이 계정이 실제 일별 응답을 지원하는지 확인합니다.
          // 기존 코드는 이 판단보다 먼저 segments를 만들어서, 첫 실행에서는 fallback 계정도
          // 30일 구간으로 고정되는 버그가 있었습니다.
          const dayByDayFallback = await naverPreflightDailyGranularity(credentials, until).catch(error => {
            console.log(`[naver-preflight] 전체 확인 실패 - 기본 30일 구간으로 진행: ${error?.message || error}`);
            return naverNeedsDayByDayFallback.has(credentials.customerId);
          });
          const segmentSize = dayByDayFallback ? 10 : 30;
          const segments = splitIntoChunks(since, until, segmentSize);

          // 긴 기간 백필은 '계정/캠페인 전체 기간 + 세부 최근 구간'으로 처리합니다.
          // 일반 계정은 최근 90일, 일자별 재조회가 필요한 대형 계정은 최근 30일만 소재/키워드를
          // 다시 수집합니다. 기존 DB의 더 오래된 세부 행은 삭제하지 않습니다.
          const requestedDetailDays = days > 90
            ? (dayByDayFallback ? NAVER_FALLBACK_DETAIL_HISTORY_DAYS : NAVER_DETAIL_HISTORY_DAYS)
            : days;
          const detailFloorDate = new Date(`${until}T00:00:00`);
          detailFloorDate.setDate(detailFloorDate.getDate() - Math.max(0, requestedDetailDays - 1));
          const detailFloor = detailFloorDate.toISOString().slice(0, 10);
          console.log(`[naver-sync] 전체 ${since}~${until}, 구간=${segmentSize}일, 소재/키워드 백필=${detailFloor}~${until}${dayByDayFallback ? ' (일자별 fallback 계정)' : ''}`);
          const total = { count: 0, campaignCount: 0, creativeCount: 0, keywordCount: 0 };
          let lastValidation = null;
          const failedSegments = [];
          for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const isLast = i === segments.length - 1;
            const active = activeBackgroundSyncs.get(syncKey);
            if (active) active.progress = `구간 ${i + 1}/${segments.length} (${seg.since}~${seg.until}) 수집 중`;
            console.log(`[naver-sync] 구간 ${i + 1}/${segments.length} 시작: ${seg.since}~${seg.until}`);
            // (2026-08-31) 예전엔 구간 하나가 예외를 던지면(메모리 안전장치, 검증 불일치,
            // 네이버 일시 오류 등) 그 예외가 이 반복문 전체를 뚫고 나가서, 이미 성공적으로
            // 저장된 다른 구간들까지 전부 '실패'로 기록되는 버그가 있었습니다. 6개월처럼
            // 구간이 많아질수록(12~18개) 그중 하나만 걸려도 전체가 실패로 보이는 것이
            // "6개월 이상만 계속 실패한다"는 증상의 핵심 원인이었습니다. 이제 구간마다
            // 개별로 실패를 기록하고 다음 구간으로 계속 진행합니다.
            let r;
            try {
              r = await syncNaverRange(seg.since, seg.until, isLast, detailFloor);
            } catch (error) {
              const msg = error instanceof Error ? error.message : String(error);
              console.error(`[naver-sync] 구간 ${i + 1}/${segments.length} (${seg.since}~${seg.until}) 실패, 다음 구간으로 계속 진행합니다: ${msg}`);
              failedSegments.push({ since: seg.since, until: seg.until, error: msg });
              if (global.gc) global.gc();
              continue;
            }
            total.count += r.count; total.campaignCount += r.campaignCount; total.creativeCount += r.creativeCount; total.keywordCount += r.keywordCount;
            lastValidation = r.validation;
            console.log(`[naver-sync] 구간 ${i + 1}/${segments.length} 완료: 일별 ${r.count}행, 캠페인 ${r.campaignCount}행, 소재 ${r.creativeCount}행, 키워드 ${r.keywordCount}행`);
            // (2026-08-31) 구간이 끝나도 V8이 곧바로 GC를 돌리지 않아 이전 구간의 데이터가
            // 다음 구간까지 누적되는 사고가 있었습니다(새 구간 시작 전인데 이미 힙 3.6GB+).
            // railway.toml에서 --expose-gc로 켜둔 global.gc()를 여기서 명시적으로 호출해,
            // 다음 구간이 항상 낮은 기준점에서 시작하도록 강제로 정리합니다.
            if (global.gc) {
              const beforeGc = process.memoryUsage().heapUsed;
              global.gc();
              const afterGc = process.memoryUsage().heapUsed;
              console.log(`[메모리] 구간 ${i + 1}/${segments.length} 완료 후 강제 정리 - ${(beforeGc / 1048576).toFixed(0)}MB → ${(afterGc / 1048576).toFixed(0)}MB`);
            }
          }
          const succeededSegments = segments.length - failedSegments.length;
          if (succeededSegments === 0 && segments.length > 0) {
            // 전 구간이 다 실패했으면 이건 진짜 실패입니다 - 예전처럼 예외를 던져 실패로 기록합니다.
            throw new Error(failedSegments[0]?.error || '모든 구간이 실패했습니다.');
          }
          if (failedSegments.length) {
            console.log(`[naver-sync] 전체 ${segments.length}구간 중 ${succeededSegments}개 성공, ${failedSegments.length}개 실패: ${JSON.stringify(failedSegments.map(f => `${f.since}~${f.until}`))}`);
          }
          let statusRecorded = true;
          try {
            const partialNote = failedSegments.length
              ? `일부 구간 실패(${succeededSegments}/${segments.length}개 구간 성공) - 실패 구간: ${failedSegments.map(f => `${f.since}~${f.until}`).join(', ')}. 실패한 기간만 다시 좁혀서 재시도하면 채워집니다.`
              : null;
            await recordSyncResult(tenantId, advertiserId, channel, { ok: true, count: total.count, note: partialNote });
          } catch (error) {
            // 데이터 수집/저장 자체가 끝난 뒤 '마지막 상태 표시 UPDATE'만 일시 실패한 경우입니다.
            // 이 예외를 밖으로 던지면 실제 데이터는 정상인데 UI에 '실패'로 기록되는 잘못된 판정이 생깁니다.
            statusRecorded = false;
            console.error(`[네이버 동기화] 데이터 저장은 완료됐지만 최종 상태 기록이 지연됩니다: ${error?.message || error}`);
            scheduleSyncResultRetry(tenantId, advertiserId, channel, { ok: true, count: total.count });
          }
          return { ok: true, channel, ...total, since, until, segments: segments.length, detailSince: detailFloor, validation: lastValidation, statusRecorded };
        };
        const onNaverFail = async (error) => {
          const msg = error instanceof Error ? error.message : '네이버 API 호출에 실패했습니다.';
          await recordSyncResult(tenantId, advertiserId, channel, { ok: false, error: msg }).catch(() => {});
          return msg;
        };

        if (days > 90) {
          activeBackgroundSyncs.set(syncKey, { startedAt: new Date().toISOString(), days });
          console.log(`[백그라운드 동기화 시작] naver advertiser=${advertiserId} 최근 ${days}일`);
          doNaverSync()
            .then(r => console.log(`[백그라운드 동기화 완료] naver advertiser=${advertiserId} ${r.count}일치 (캠페인 ${r.campaignCount}행, 소재 ${r.creativeCount}행, 키워드 ${r.keywordCount}행)`))
            .catch(async (error) => {
              const msg = await onNaverFail(error);
              console.error(`[백그라운드 동기화 실패] naver advertiser=${advertiserId}: ${msg}`);
            })
            .finally(() => activeBackgroundSyncs.delete(syncKey));
          return sendJson(res, 202, {
            ok: true, background: true, channel, days,
            message: `${days}일치 수집을 백그라운드에서 시작했습니다. 계정·캠페인은 전체 기간을 수집하고, 대형 계정의 안정성을 위해 소재·키워드 장기 백필은 최근 구간만 수집합니다. '데이터 수집 현황'에서 완료 여부를 확인하세요.`,
          });
        }

        try {
          return sendJson(res, 200, await doNaverSync());
        } catch (error) {
          return sendJson(res, 502, { error: await onNaverFail(error) });
        }
      }

      if (channel === 'google') {
        if (!googleAdsConfigured()) return sendJson(res, 400, { error: `구글 광고 API 환경변수가 설정되지 않았습니다: ${googleAdsMissingEnv().join(', ')}` });
        try {
          const customerId = normalizeGoogleCustomerId(account.account_id);
          // 날짜 계산은 Meta 동기화와 같은 기준을 씁니다.
          const until = isYesterdayOnly ? (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })() : new Date().toISOString().slice(0, 10);
          const sinceDate = isYesterdayOnly ? new Date(`${until}T00:00:00`) : (() => { const d = new Date(); d.setDate(d.getDate() - Math.max(0, days - 1)); return d; })();
          const since = sinceDate.toISOString().slice(0, 10);
          // 소재·키워드는 Meta처럼 최근 90일까지만 세부 수집합니다(계정·캠페인은 요청 기간 전체).
          const detailSinceDate = isYesterdayOnly ? new Date(`${until}T00:00:00`) : (() => { const d = new Date(); d.setDate(d.getDate() - Math.min(89, days - 1)); return d; })();
          const detailSince = detailSinceDate.toISOString().slice(0, 10);
          // 동시에 몰리면 429가 나기 쉬워 순서대로 조회합니다.
          const accountRows = await googleAdsFetchLevelDaily(customerId, since, until, 'account');
          const campaignRows = await googleAdsFetchLevelDaily(customerId, since, until, 'campaign');
          const adRows = await googleAdsFetchLevelDaily(customerId, detailSince, until, 'ad');
          const keywordRows = await googleAdsFetchLevelDaily(customerId, detailSince, until, 'keyword');
          // 계정 전체 숫자는 Meta처럼 계정(customer) 레벨 원천을 그대로 저장해 구글 광고 화면 합계와 맞춥니다.
          const dailyRows = accountRows.sort((a, b) => a.date.localeCompare(b.date));
          await upsertDailyMetrics(tenantId, advertiserId, channel, dailyRows);
          await upsertCampaignDailyMetrics(tenantId, advertiserId, channel, campaignRows);
          await upsertCreativeDailyMetrics(tenantId, advertiserId, channel, adRows);
          await upsertKeywordDailyMetrics(tenantId, advertiserId, channel, keywordRows);
          try {
            await upsertEntityStatuses(tenantId, advertiserId, channel, await googleAdsFetchEntityStatuses(customerId));
          } catch (statusError) {
            console.error('[google-entity-status] 상태 동기화 실패(성과 동기화는 정상 완료됨):', statusError?.message || statusError);
          }
          const validation = await recordValidation(tenantId, advertiserId, channel, since, until, accountRows, campaignRows, 'Google 계정 레벨 원천(저장 기준) vs 캠페인 합산(진단용)', customerId);
          await recordSyncResult(tenantId, advertiserId, channel, { ok: true, count: dailyRows.length });
          return sendJson(res, 200, { ok: true, channel, count: dailyRows.length, campaignCount: campaignRows.length, creativeCount: adRows.length, keywordCount: keywordRows.length, since, until, validation });
        } catch (error) {
          const msg = error instanceof Error ? error.message : '구글 광고 API 호출에 실패했습니다.';
          await recordSyncResult(tenantId, advertiserId, channel, { ok: false, error: msg });
          return sendJson(res, error?.status === 400 ? 400 : 502, { error: msg });
        }
      }

      if (channel === 'kakao') {
        if (!kakaoMomentConfigured()) return sendJson(res, 400, { error: `카카오모먼트 환경변수가 설정되지 않았습니다: ${kakaoMomentMissingEnv().join(', ')}` });
        try {
          const token = await getKakaoMomentToken(tenantId);
          const adAccountId = normalizeKakaoAdAccountId(account.account_id);
          if (!adAccountId) throw Object.assign(new Error('카카오 광고계정 ID가 올바르지 않습니다(숫자만).'), { status: 400 });
          // 날짜는 한국시간 기준. 오늘 숫자는 카카오가 따로(TODAY) 주고, 다음 날 아침 8시쯤 확정됩니다.
          const plan = kakaoSyncPlan(isYesterdayOnly ? 0 : days);
          const result = await kakaoMomentFetchAccount(token, adAccountId, plan);
          const dailyRows = result.dailyRows.sort((a, b) => a.date.localeCompare(b.date));
          await upsertDailyMetrics(tenantId, advertiserId, channel, dailyRows);
          await upsertCampaignDailyMetrics(tenantId, advertiserId, channel, result.campaignRows);
          await upsertCreativeDailyMetrics(tenantId, advertiserId, channel, result.creativeRows);
          try {
            await upsertEntityStatuses(tenantId, advertiserId, channel, result.statuses);
          } catch (statusError) {
            console.error('[kakao-entity-status] 상태 저장 실패(성과 저장은 정상 완료됨):', statusError?.message || statusError);
          }
          // 메시지광고(카카오모먼트 "메시지" 메뉴)는 캠페인 보고서와 따로라 별도로 읽습니다. 실패해도 광고 성과 저장은 그대로 둡니다.
          let messages = null;
          try {
            const msg = await kakaoMomentFetchMessageAds(token, adAccountId, { days: isYesterdayOnly ? 0 : days });
            // 구매·구매금액은 메시지 보고서에서 따로 읽습니다. 실패해도 비용·클릭 저장은 그대로 합니다.
            let conv = { rows: msg.rows, errors: [], count: 0 };
            try { conv = await kakaoMomentFetchMessageConversions(token, adAccountId, msg.rows); }
            catch (convError) { if (convError?.kakaoStatus === 401) throw convError; conv.errors.push(convError?.message || String(convError)); }
            msg.rows = conv.rows;
            if (conv.errors.length) console.warn('[카카오 메시지광고] 구매 보고서 일부 실패:', adAccountId, conv.errors.slice(0, 3).join(' / '));
            await upsertKakaoMessageAds(tenantId, advertiserId, adAccountId, msg.rows);
            const clickRows = await applyKakaoMessageSplit(tenantId, advertiserId, msg.rows);
            messages = { channels: msg.profiles.length, count: msg.rows.length, clickRows, conversions: conv.count, errors: [...msg.errors, ...conv.errors].slice(0, 5) };
            if (!msg.profiles.length) messages.note = '이 광고계정에서 볼 수 있는 카카오톡 채널이 없습니다. 로그인한 카카오계정이 채널 관리자인지 확인해 주세요.';
          } catch (messageError) {
            console.error('[카카오 메시지광고] 수집 실패(광고 성과 저장은 정상 완료됨):', adAccountId, messageError?.message || messageError);
            messages = { error: messageError?.message || String(messageError) };
          }
          await pgPool.query(`UPDATE kakao_moment_auth SET last_used_at=now(), last_error=NULL WHERE tenant_id=$1`, [tenantId]).catch(() => {});
          await recordSyncResult(tenantId, advertiserId, channel, { ok: true, count: dailyRows.length });
          return sendJson(res, 200, { ok: true, channel, count: dailyRows.length, campaignCount: result.campaignRows.length, creativeCount: result.creativeRows.length, adGroupCount: result.adGroupCount, since: plan.since, until: plan.until, messages });
        } catch (error) {
          const msg = error instanceof Error ? error.message : '카카오모먼트 API 호출에 실패했습니다.';
          console.error('[카카오모먼트 동기화 실패]', advertiserId, msg);
          await recordSyncResult(tenantId, advertiserId, channel, { ok: false, error: msg });
          if (error?.kakaoStatus === 401) await pgPool.query(`UPDATE kakao_moment_auth SET last_error=$2 WHERE tenant_id=$1`, [tenantId, cleanText(msg, 300)]).catch(() => {});
          return sendJson(res, error?.status === 400 ? 400 : 502, { error: msg });
        }
      }

      if (!IMPLEMENTED_METRIC_CHANNELS.has(channel)) return sendJson(res, 501, { error: `${channel} 커넥터는 아직 구현되지 않았습니다.`, status: 'connector_unimplemented' });
      return sendJson(res, 400, { error: `${channel} 동기화 요청을 처리할 수 없습니다.` });
    }

    async function parseMetricQuery() {
      const query = new URLSearchParams((req.url || '').split('?')[1] || '');
      const from = query.get('from') || query.get('since') || '';
      const to = query.get('to') || query.get('until') || '';
      const advertiserId = query.get('advertiserId') || '';
      const channels = (query.get('channel') || '').split(',').map(v => v.trim()).filter(Boolean);
      // 권한 분리: 이 요청 사용자가 광고주 범위 제한이 있는 팀원이면(owner/전체 접근 아님),
      // accessibleAdvertiserIds에 그 범위만 담습니다. filterMetricRows/metricConnectionStatus가
      // 이 값을 보고 그 범위 밖 데이터는 결과에서 완전히 제외합니다.
      // 중요: 인증 자체가 안 되면(비로그인, 무효 토큰) 이 함수가 예전엔 "제한 없음"으로
      // 취급해서 전체 데이터를 그대로 돌려주는 심각한 취약점이 있었습니다 - 여기서 바로
      // 401을 응답하고 null을 반환합니다(호출부는 null이면 즉시 return해야 합니다).
      const requester = req.requester;
      if (!requester) { sendJson(res, 401, { error: '인증이 필요합니다.' }); return null; }
      const accessibleAdvertiserIds = !requester.isOwner && requester.advertiserIds ? requester.advertiserIds.map(String) : null;
      return { query, from, to, advertiserId, channels, accessibleAdvertiserIds };
    }
    function filterMetricRows(rows, filters) {
      return (rows || []).filter(row =>
        (!filters.advertiserId || String(row.advertiserId) === filters.advertiserId) &&
        (!filters.accessibleAdvertiserIds || filters.accessibleAdvertiserIds.includes(String(row.advertiserId))) &&
        (!filters.channels.length || filters.channels.includes(String(row.channel))) &&
        (!filters.from || !row.date || String(row.date) >= filters.from) &&
        (!filters.to || !row.date || String(row.date) <= filters.to)
      );
    }
    function advertiserNameMap(db) { return new Map((db.advertisers || []).map(a => [String(a.id), a.name])); }
    function decorateRows(rows, db) {
      const names = advertiserNameMap(db);
      return rows.map(row => ({ ...row, advertiserName: names.get(String(row.advertiserId)) || String(row.advertiserId) }));
    }
    function withDerived(row) {
      const impressions = metricNumber(row.impressions), clicks = metricNumber(row.clicks), spend = metricNumber(row.spend), dbCount = metricNumber(row.dbCount), purchases = metricNumber(row.purchases), revenue = metricNumber(row.revenue);
      const addToCart = metricNumber(row.addToCart), completeRegistration = metricNumber(row.completeRegistration), initiateCheckout = metricNumber(row.initiateCheckout);
      // DB(Lead)와 구매(Purchase)는 서로 다른 전환입니다. 합계는 "총 전환"을 표시하는 화면에서만
      // totalConversions로 사용하고, DB/구매 전용 KPI는 각각의 전용 분모로 계산합니다.
      const totalConversions = dbCount + purchases;
      return { ...row, impressions, clicks, spend, dbCount, purchases, revenue, addToCart, completeRegistration, initiateCheckout, totalConversions,
        ctr: impressions ? clicks / impressions * 100 : 0,
        cpc: clicks ? spend / clicks : 0,
        cpm: impressions ? spend / impressions * 1000 : 0,
        cvr: clicks ? totalConversions / clicks * 100 : 0,
        cpa: totalConversions ? spend / totalConversions : 0,
        dbCvr: clicks ? dbCount / clicks * 100 : 0,
        dbCpa: dbCount ? spend / dbCount : 0,
        purchaseCvr: clicks ? purchases / clicks * 100 : 0,
        purchaseCpa: purchases ? spend / purchases : 0,
        roas: spend ? revenue / spend * 100 : 0 };

    }
    function groupMetrics(rows, keyFn, seedFn) {
      const map = new Map();
      for (const row of rows) {
        const key = keyFn(row);
        const cur = map.get(key) || seedFn(row);
        cur.impressions += metricNumber(row.impressions); cur.clicks += metricNumber(row.clicks); cur.spend += metricNumber(row.spend); cur.dbCount += metricNumber(row.dbCount); cur.purchases += metricNumber(row.purchases); cur.revenue += metricNumber(row.revenue);
        cur.addToCart = (cur.addToCart || 0) + metricNumber(row.addToCart); cur.completeRegistration = (cur.completeRegistration || 0) + metricNumber(row.completeRegistration); cur.initiateCheckout = (cur.initiateCheckout || 0) + metricNumber(row.initiateCheckout);
        if (row.date) { cur.from = !cur.from || row.date < cur.from ? row.date : cur.from; cur.to = !cur.to || row.date > cur.to ? row.date : cur.to; }
        map.set(key, cur);
      }
      return Array.from(map.values()).map(withDerived);
    }
    function metricConnectionStatus(db, filters) {
      let selected = filters.advertiserId ? db.advertisers.filter(a => String(a.id) === filters.advertiserId) : db.advertisers;
      if (filters.accessibleAdvertiserIds) selected = selected.filter(a => filters.accessibleAdvertiserIds.includes(String(a.id)));
      return selected.flatMap(adv => (adv.accounts || []).map(acc => ({
        advertiserId: String(adv.id), advertiserName: adv.name, channel: acc.channel,
        status: acc.status !== 'connected' ? 'disconnected' : IMPLEMENTED_METRIC_CHANNELS.has(acc.channel) ? (acc.last_sync_error ? 'error' : 'connected') : 'connector_unimplemented',
        lastSyncedAt: acc.last_synced_at || null, lastRowCount: acc.last_row_count || 0, error: acc.last_sync_error || null,
      })));
    }
    function metricMeta(db, filters) { return { from: filters.from || null, to: filters.to || null, connections: metricConnectionStatus(db, filters), generatedAt: new Date().toISOString() }; }

    // ── 광고주 포털 전용 대시보드 - 세션의 advertiserId로 강제 고정합니다 ──────
    // 설정 > 내 정보 > Claude 연결: 내가 만든 연결만 보고 끊습니다.
    if (pathname === '/api/claude-connections' || pathname.startsWith('/api/claude-connections/')) {
      const requester = req.requester;
      if (requester.isAdvertiserAccount) return sendJson(res, 403, { error: '회사 직원 계정만 쓸 수 있어요.' });
      await ensureConnectorTables();
      const tenantId = await getCurrentTenantId();
      if (req.method === 'GET' && pathname === '/api/claude-connections') {
        const rows = (await pgPool.query(
          `SELECT c.id, c.owner_tag, c.user_key, c.created_at, c.last_used_at FROM claude_connections c
            WHERE c.tenant_id=$1 AND c.user_key=$2 AND c.activated_at IS NOT NULL
              AND EXISTS (SELECT 1 FROM claude_connection_tokens t WHERE t.connection_id=c.id AND t.expires_at > now())
            ORDER BY c.created_at DESC`, [tenantId, userKeyOf(requester)])).rows;
        const items = [];
        for (const r of rows) if (await connectorUser(r)) items.push({ id: r.id, connectedAt: r.created_at, lastUsedAt: r.last_used_at });
        return sendJson(res, 200, { url: `${CONNECTOR_ORIGIN}${CONNECTOR_MCP_PATH}`, items });
      }
      const one = pathname.match(/^\/api\/claude-connections\/([0-9a-f-]{36})$/i);
      if (req.method === 'DELETE' && one) {
        const gone = await pgPool.query('DELETE FROM claude_connections WHERE id=$1 AND tenant_id=$2 AND user_key=$3 RETURNING id', [one[1], tenantId, userKeyOf(requester)]);
        if (!gone.rows.length) return sendJson(res, 404, { error: '연결을 찾을 수 없어요.' });
        addLog({ action: 'claude_disconnected', email: requester.email, actorId: requester.id, ip: getClientIp(req), result: 'success' });
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 404, { error: '없는 주소입니다.' });
    }

    if (req.method === 'GET' && pathname === '/api/metrics/daily') {
      const tenantId = await getCurrentTenantId(); const filters = await parseMetricQuery(); if (!filters) return true; const db = (await pgReadDb(tenantId, { ...filters, tables: ['daily'] }));
      const rows = decorateRows(filterMetricRows(db.dailyMetrics, filters), db).sort((a,b) => String(a.date).localeCompare(String(b.date)));
      return sendJson(res, 200, { rows, meta: metricMeta(db, filters) });
    }
    if (req.method === 'GET' && pathname === '/api/metrics/summary') {
      const tenantId = await getCurrentTenantId(); const filters = await parseMetricQuery(); if (!filters) return true; const db = (await pgReadDb(tenantId, { ...filters, tables: ['daily'] })); const source = filterMetricRows(db.dailyMetrics, filters);
      const summary = withDerived(aggregateMetricRows(source));
      return sendJson(res, 200, { summary, meta: metricMeta(db, filters) });
    }
    if (req.method === 'GET' && pathname === '/api/metrics/media') {
      const tenantId = await getCurrentTenantId(); const filters = await parseMetricQuery(); if (!filters) return true; const db = (await pgReadDb(tenantId, { ...filters, tables: ['daily'] })); const names = advertiserNameMap(db); const source = filterMetricRows(db.dailyMetrics, filters);
      const rows = groupMetrics(source, r => `${r.channel}`, r => ({ channel: r.channel, impressions:0, clicks:0, spend:0, dbCount:0, purchases:0, revenue:0 })).sort((a,b)=>b.spend-a.spend);
      void names;
      return sendJson(res, 200, { rows, meta: metricMeta(db, filters) });
    }
    if (req.method === 'GET' && pathname === '/api/metrics/advertisers') {
      const tenantId = await getCurrentTenantId(); const filters = await parseMetricQuery(); if (!filters) return true; const db = (await pgReadDb(tenantId, { ...filters, tables: ['daily'] })); const names = advertiserNameMap(db); const source = filterMetricRows(db.dailyMetrics, filters);
      const rows = groupMetrics(source, r => `${r.advertiserId}`, r => ({ advertiserId: r.advertiserId, advertiserName: names.get(String(r.advertiserId)) || String(r.advertiserId), impressions:0, clicks:0, spend:0, dbCount:0, purchases:0, revenue:0 })).sort((a,b)=>b.spend-a.spend);
      return sendJson(res, 200, { rows, meta: metricMeta(db, filters) });
    }

    // ── 세트(광고그룹) 하위 소재 목록 + 기간 성과 ─────────────────────────────
    // DB(동기화된 creative_daily_metrics)만 읽습니다. 매체 API는 부르지 않습니다.
    if (req.method === 'GET' && pathname === '/api/campaigns/ads') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!pgPool) return sendJson(res, 503, { error: 'DB가 연결되지 않았습니다.' });
      const tenantId = await getCurrentTenantId();
      const q = new URL(req.url, 'http://x').searchParams;
      const campaignId = cleanText(q.get('campaignId') || '', 120);
      const adgroupId = cleanText(q.get('adgroupId') || '', 120);
      const channel = cleanText(q.get('channel') || '', 20);
      const requestedAdvertiserId = cleanText(q.get('advertiserId') || '', 120);
      const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '') ? q.get('from') : '';
      const toDate = /^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '') ? q.get('to') : '';
      if (!campaignId || !adgroupId || !channel || !requestedAdvertiserId || !fromDate || !toDate) return sendJson(res, 400, { error: 'campaignId, adgroupId, channel, advertiserId, from, to가 필요합니다.' });
      const advertiserId = await resolveCampaignAdvertiserId(requester, requestedAdvertiserId, channel);
      if (!advertiserId) return sendJson(res, 403, { error: CAMPAIGN_ACCESS_DENIED });
      try {
        const params = [tenantId, advertiserId, channel, campaignId, adgroupId, fromDate, toDate];
        const [sums, info] = await Promise.all([pgPool.query(CAMPAIGN_ADS_SUM_SQL, params), pgPool.query(CAMPAIGN_ADS_INFO_SQL, params)]);
        const ids = sums.rows.map(r => String(r.ad_id));
        const statuses = ids.length ? (await pgPool.query(CAMPAIGN_ADS_STATUS_SQL, [tenantId, advertiserId, channel, ids]).catch(() => ({ rows: [] }))).rows : [];
        const rows = mergeCampaignAds(sums.rows, info.rows, statuses);
        return sendJson(res, 200, { rows, adgroupName: rows.find(r => r.adgroupName)?.adgroupName || '' });
      } catch (error) {
        console.error('[campaigns/ads] 소재 조회 실패', error?.message || error);
        return sendJson(res, 500, { error: '소재 목록을 불러오지 못했습니다.' });
      }
    }

    // ── 광고그룹·광고세트 목록 조회 (캠페인 하위) ───────────────────────────
    if (req.method === 'GET' && pathname === '/api/campaigns/adgroups') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const q = new URL(req.url, 'http://x').searchParams;
      const campaignId = cleanText(q.get('campaignId') || '', 120);
      const channel = cleanText(q.get('channel') || '', 20);
      const requestedAdvertiserId = cleanText(q.get('advertiserId') || '', 120);
      if (!campaignId || !channel || !requestedAdvertiserId) return sendJson(res, 400, { error: 'campaignId, channel, advertiserId가 필요합니다.' });
      const advertiserId = await resolveCampaignAdvertiserId(requester, requestedAdvertiserId, channel);
      if (!advertiserId) return sendJson(res, 403, { error: CAMPAIGN_ACCESS_DENIED });
      // 선택 기간(from~to)의 세트별 성과를 붙입니다. DB 전송량을 줄이려고 원본 행이 아니라
      // 세트별 합계(GROUP BY)만 받아옵니다 - 세트 수만큼의 행만 오갑니다.
      const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '') ? q.get('from') : '';
      const toDate = /^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '') ? q.get('to') : '';
      const adgroupActiveOnly = q.get('status') === 'active';
      const withAdgroupMetrics = async (allRows) => {
        // status=active면 꺼진 세트는 빼고, 남은 세트의 성과만 DB에서 합산합니다.
        const list = adgroupActiveOnly ? allRows.filter(item => item.status !== 'off') : allRows;
        if (!fromDate || !toDate || !pgPool || !list.length) return list;
        const sumSql = (table) => `SELECT adgroup_id, SUM(impressions)::float8 AS impressions, SUM(clicks)::float8 AS clicks, SUM(spend)::float8 AS spend,
            SUM(db_count)::float8 AS db_count, SUM(purchases)::float8 AS purchases, SUM(revenue)::float8 AS revenue
          FROM ${table} WHERE tenant_id=$1 AND advertiser_id::text=$2 AND channel=$3 AND campaign_id=$4 AND date BETWEEN $5 AND $6 AND adgroup_id IS NOT NULL
          GROUP BY adgroup_id`;
        const params = [tenantId, advertiserId, channel, campaignId, fromDate, toDate];
        let rows = (await pgPool.query(sumSql('creative_daily_metrics'), params).catch(() => ({ rows: [] }))).rows;
        // 검색광고는 소재 단위 성과가 없는 캠페인(쇼핑·키워드 위주)이 있어, 그럴 때만 키워드 합계로 대신합니다.
        if (!rows.length && channel !== 'meta') rows = (await pgPool.query(sumSql('keyword_daily_metrics'), params).catch(() => ({ rows: [] }))).rows;
        const byId = new Map(rows.map(r => [String(r.adgroup_id), r]));
        return list.map(item => {
          const m = byId.get(String(item.id));
          return { ...item, metrics: m ? { impressions: Number(m.impressions) || 0, clicks: Number(m.clicks) || 0, spend: Number(m.spend) || 0, dbCount: Number(m.db_count) || 0, purchases: Number(m.purchases) || 0, revenue: Number(m.revenue) || 0 } : null };
        });
      };

      if (channel === 'meta') {
        if (!metaConfigured()) return sendJson(res, 400, { error: 'Meta API가 설정되지 않았습니다.' });
        // 공유 토큰으로 조회하므로, 광고주 범위가 정해진 계정은 캠페인이 그 광고주 소속인지 먼저 확인합니다.
        if (aiActionAdvertiserScope(requester) !== null) {
          const own = await checkMetaTargetOwnership(tenantId, advertiserId, campaignId);
          if (!own.owned) return sendJson(res, 403, { error: CAMPAIGN_ACCESS_DENIED });
        }
        try {
          const data = await metaGraphGet(`/${campaignId}/adsets`, {
            fields: 'id,name,status,effective_status,daily_budget,lifetime_budget,bid_amount,optimization_goal,start_time,end_time',
            limit: '200',
            ...(adgroupActiveOnly ? { effective_status: JSON.stringify(META_ACTIVE_STATUSES) } : {}),
          });
          const adsets = (data.data || []).map(s => {
            // 캠페인 예산(CBO)을 쓰면 세트에는 예산이 없습니다 - 이때 세트 예산 수정은 막습니다.
            const hasBudget = Number(s.daily_budget || s.lifetime_budget || 0) > 0;
            return {
              id: s.id, name: s.name, level: 'adset',
              budget: Number(s.daily_budget || s.lifetime_budget || 0),
              budgetType: s.daily_budget ? 'daily' : 'total',
              budgetLevel: hasBudget ? 'adset' : 'campaign',
              status: metaCampaignStatus(s.effective_status || s.status),
              startAt: s.start_time || '', endAt: s.end_time || '',
              optimizationGoal: s.optimization_goal || '',
              platform: 'meta', advertiserId, parentCampaignId: campaignId,
              capability: { toggle: true, schedule: true, budgetEdit: hasBudget, upload: false },
            };
          });
          return sendJson(res, 200, await withAdgroupMetrics(adsets));
        } catch (error) {
          return sendJson(res, 502, { error: error?.message || 'Meta 광고세트 조회 실패' });
        }
      }

      if (channel === 'naver') {
        const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver');
        if (!account || !account.api_key) return sendJson(res, 400, { error: '네이버 계정이 연결되지 않았습니다.' });
        const credentials = { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
        try {
          const rows = await naverApiRequest('GET', '/ncc/adgroups', { nccCampaignId: campaignId }, credentials);
          const adgroups = (Array.isArray(rows) ? rows : []).map(ag => ({
            id: ag.nccAdgroupId, name: ag.name || '', level: 'adgroup',
            budget: Number(ag.budget || ag.dailyBudget || 0), budgetType: 'daily',
            status: ag.userLock ? 'off' : (ag.status === 'ELIGIBLE' ? 'on' : 'review'),
            platform: 'naver', advertiserId, parentCampaignId: campaignId,
            capability: { toggle: true, schedule: true, budgetEdit: true, upload: false },
          }));
          return sendJson(res, 200, await withAdgroupMetrics(adgroups));
        } catch (error) {
          return sendJson(res, 502, { error: error?.message || '네이버 광고그룹 조회 실패' });
        }
      }

      if (channel === 'google') {
        if (!googleAdsConfigured()) return sendJson(res, 400, { error: `구글 광고 API 환경변수가 설정되지 않았습니다: ${googleAdsMissingEnv().join(', ')}` });
        try {
          const customerId = await googleCustomerIdForAdvertiser(advertiserId);
          const rows = await googleAdsListAdGroups(customerId, campaignId);
          const adgroups = rows.map(ag => ({
            id: ag.id, name: ag.name, level: 'adgroup',
            // 구글 광고그룹에는 예산이 없습니다(캠페인 예산을 함께 씀). 금액 칸에는 0을 두고 화면에서 "캠페인 예산 공유"로 표시합니다.
            budget: 0, budgetType: 'daily', budgetLevel: 'campaign', cpcBid: ag.cpcBid,
            status: ag.status === 'ENABLED' ? 'on' : ag.status === 'PAUSED' ? 'off' : 'review',
            platform: 'google', advertiserId, parentCampaignId: campaignId,
            capability: { toggle: true, schedule: true, budgetEdit: false, upload: false },
          }));
          return sendJson(res, 200, await withAdgroupMetrics(adgroups));
        } catch (error) {
          return sendJson(res, error?.status === 400 ? 400 : 502, { error: error?.message || '구글 광고그룹 조회 실패' });
        }
      }
      return sendJson(res, 400, { error: `${channel} 매체는 광고그룹 조회를 지원하지 않습니다.` });
    }

    if (req.method === 'GET' && pathname === '/api/metrics/campaigns') {
      // 예전엔 광고주 계정은 상품명에 "INSIGHT"가 들어간 구독일 때만 캠페인별 성과를 내려줬습니다.
      // 지금 상품(계약·구독)에는 그런 이름이 없어서 모든 광고주 로그인이 403을 받았고,
      // 캠페인 관리·대시보드에서 캠페인은 보이는데 소진·매출이 전부 0으로 나왔습니다(2026-12-22).
      // 성과 보기는 무료라 등급으로 막지 않습니다. 자기 광고주 데이터만 보이는 범위 제한은 parseMetricQuery가 그대로 합니다.
      const tenantId = await getCurrentTenantId(); const filters = await parseMetricQuery(); if (!filters) return true; const db = (await pgReadDb(tenantId, { ...filters, tables: ['campaign'] })); const names = advertiserNameMap(db); const source = filterMetricRows(db.campaignMetrics, filters);
      const rows = groupMetrics(source, r => `${r.advertiserId}|${r.channel}|${r.campaignId}`, r => ({ advertiserId:r.advertiserId, advertiserName:names.get(String(r.advertiserId))||String(r.advertiserId), channel:r.channel, campaignId:r.campaignId, campaignName:r.campaignName, impressions:0, clicks:0, spend:0, dbCount:0, purchases:0, revenue:0 })).sort((a,b)=>b.spend-a.spend);
      return sendJson(res, 200, { rows, dailyRows: decorateRows(source, db), meta: metricMeta(db, filters) });
    }
    if (req.method === 'GET' && pathname === '/api/metrics/creatives') {
      const tenantId = await getCurrentTenantId(); const filters = await parseMetricQuery(); if (!filters) return true; const db = (await pgReadDb(tenantId, { ...filters, tables: ['creative'] })); const names = advertiserNameMap(db); const source = filterMetricRows(db.creativeDailyMetrics, filters);
      const grouped = new Map();
      for (const row of source) {
        const key=`${row.advertiserId}|${row.channel}|${row.adId}`;
        const cur=grouped.get(key)||{advertiserId:row.advertiserId,advertiserName:names.get(String(row.advertiserId))||String(row.advertiserId),channel:row.channel,campaignId:row.campaignId||'',campaignName:row.campaignName||'',campaignType:row.campaignType||'',adgroupId:row.adgroupId||'',adgroupName:row.adgroupName||'',adId:row.adId,adName:row.adName,thumbnailUrl:row.thumbnailUrl||null,mediaType:row.mediaType||null,carouselImages:row.carouselImages||null,title:row.title||'',body:row.body||'',description:row.description||'',cta:row.cta||'',impressions:0,clicks:0,spend:0,dbCount:0,purchases:0,addToCart:0,completeRegistration:0,initiateCheckout:0,revenue:0};
        cur.impressions+=metricNumber(row.impressions);cur.clicks+=metricNumber(row.clicks);cur.spend+=metricNumber(row.spend);cur.dbCount+=metricNumber(row.dbCount);cur.purchases+=metricNumber(row.purchases);cur.addToCart+=metricNumber(row.addToCart);cur.completeRegistration+=metricNumber(row.completeRegistration);cur.initiateCheckout+=metricNumber(row.initiateCheckout);cur.revenue+=metricNumber(row.revenue);cur.thumbnailUrl=row.thumbnailUrl||cur.thumbnailUrl;cur.mediaType=row.mediaType||cur.mediaType;cur.carouselImages=row.carouselImages||cur.carouselImages;cur.title=row.title||cur.title;cur.body=row.body||cur.body;cur.description=row.description||cur.description;cur.cta=row.cta||cur.cta;grouped.set(key,cur);
      }
      // 일별 CTR 추이(trend)를 계산해 각 소재에 추가합니다.
      const _dailyMap=new Map();
      for(const row of source){const k=`${row.advertiserId}|${row.channel}|${row.adId}`;if(!_dailyMap.has(k))_dailyMap.set(k,new Map());const dm=_dailyMap.get(k);const dt=String(row.date||'').slice(0,10);if(dt){const ev=dm.get(dt)||{impressions:0,clicks:0,spend:0};ev.impressions+=metricNumber(row.impressions);ev.clicks+=metricNumber(row.clicks);ev.spend+=metricNumber(row.spend);dm.set(dt,ev);}}
      const rows=Array.from(grouped.values()).map(cur=>{const dm=_dailyMap.get(`${cur.advertiserId}|${cur.channel}|${cur.adId}`);const trend=dm?[...dm.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,v])=>v.impressions>0?parseFloat((v.clicks/v.impressions*100).toFixed(3)):0):[];const spendTrend=dm?[...dm.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,v])=>v.spend):[];return{...withDerived(cur),trend,spendTrend,days:trend.length};}).sort((a,b)=>b.spend-a.spend);
      // 지금 현재 ON/OFF 상태를 조인합니다(성과 테이블에는 상태가 없어서 별도 테이블에서 가져옵니다).
      const statusRows = pgPool ? (await pgPool.query(`SELECT advertiser_id, channel, entity_id, status FROM ad_entity_status WHERE tenant_id=$1 AND entity_type='creative'`, [tenantId])).rows : [];
      const statusMap = new Map(statusRows.map(s => [`${s.advertiser_id}|${s.channel}|${s.entity_id}`, s.status]));
      for (const row of rows) row.status = statusMap.get(`${row.advertiserId}|${row.channel}|${row.adId}`) || 'unknown';
      return sendJson(res, 200, { rows, dailyRows: decorateRows(source, db), meta: metricMeta(db, filters) });
    }
    // 소재 상세를 열 때만(목록 전체가 아니라) 그 순간 Meta 미리보기를 요청합니다 - 매번 전체 동기화에서
    // 불러오면 API 호출이 너무 많아지고, 실제로 눌러본 소재만 필요하기 때문입니다.
    if (req.method === 'GET' && pathname === '/api/creative-thumb-url') {
      const query = new URL(req.url, 'http://x').searchParams;
      const adId = cleanText(query.get('adId') || '', 60);
      if (!adId) return sendJson(res, 400, { error: 'adId가 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      if (!(await metaTargetInRequesterScope(req.requester, tenantId, adId))) return sendJson(res, 403, { error: '이 광고에 접근할 권한이 없습니다.' });
      const imageUrl = await lookupMetaAdImageUrl(adId);
      return sendJson(res, 200, { imageUrl: imageUrl && isMetaImageUrl(imageUrl) ? imageUrl : null });
    }
    if (req.method === 'GET' && pathname === '/api/creative-preview') {
      const query = new URL(req.url, 'http://x').searchParams;
      const adId = cleanText(query.get('adId') || '', 60);
      if (!adId) return sendJson(res, 400, { error: 'adId가 필요합니다.' });
      if (!metaConfigured()) return sendJson(res, 400, { error: 'META_ACCESS_TOKEN이 설정되지 않았습니다.' });
      // 광고주 범위가 정해진 계정은 자기 광고주의 광고만 미리볼 수 있습니다.
      if (!(await metaTargetInRequesterScope(req.requester, await getCurrentTenantId(), adId))) return sendJson(res, 403, { error: '이 광고에 접근할 권한이 없습니다.' });
      try {
        const previewUrl = await metaFetchAdPreview(adId);
        return sendJson(res, 200, { previewUrl });
      } catch (error) {
        return sendJson(res, 502, { error: error instanceof Error ? error.message : '미리보기 조회에 실패했습니다.' });
      }
    }

    // ── 썸네일 이미지 프록시 ─────────────────────────────────────────────
    // Meta image_url은 약 1시간 후 만료됩니다.
    // adId를 받아 Meta API에서 신선한 URL을 가져온 뒤 이미지를 스트리밍합니다.

    // ============================================================
    // 레퍼런스 수집 (콘텐츠 → 레퍼런스 수집)
    // ============================================================
    // ── 경쟁사 추적 (인사이트 > 경쟁사 분석) ─────────────────────────────────
    // ── 팀원 계정 관리 (설정 > 사용자 관리) ──────────────────────────────
    if (pathname.startsWith('/api/users')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      await ensureDefaultRoles(tenantId);
      const detailMatch = pathname.match(/^\/api\/users\/([^/]+)$/);

      if (req.method === 'GET' && pathname === '/api/users') {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const rows = await pgPool.query(
          `SELECT u.id, u.email, u.name, u.title, u.department, u.status, u.is_owner, u.is_advertiser_account, u.last_login_at, u.created_at, u.updated_at,
             u.invited_at, u.invite_expires_at, u.invited_by,
             m.role_ids, m.advertiser_ids
           FROM app_users u LEFT JOIN app_memberships m ON m.user_id = u.id
           WHERE u.tenant_id = $1 AND u.is_advertiser_account = false ORDER BY u.created_at ASC`, [tenantId]);
        // 팀원 관리에는 회사 직원 계정만 보여 줍니다. 광고주가 로그인하는 계정은 광고주 > 포털 계정(/api/advertiser-accounts)에서 관리합니다.
        // 환경변수로 로그인하는 최초 관리자는 app_users에 없어서, 이름·직책만 따로 알려 줍니다(화면에서 고칠 수 없음).
        const owner = rows.rows.some(x => x.is_owner) ? null : { name: ADMIN_USER.name, title: ADMIN_USER.title, email: ADMIN_USER.email };
        return sendJson(res, 200, { items: rows.rows, owner, inviteMail: inviteMailConfigured() });
      }

      // ── 팀원 초대 ─────────────────────────────────────────────────────
      // 계정을 status='invited'로 만들고 1회용 초대 링크를 돌려줍니다(RESEND_API_KEY·INVITE_MAIL_FROM이
      // 있으면 메일도 보냄). 이미 초대만 된 이메일이면 역할·범위를 새로 맞추고 링크를 다시 만듭니다.
      if (req.method === 'POST' && pathname === '/api/users/invite') {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const body = await readJson(req);
        const email = cleanText(body.email || '', 200).toLowerCase();
        const name = cleanText(body.name || '', 100);
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: '올바른 이메일을 입력하세요.' });
        if (!name) return sendJson(res, 400, { error: '이름을 입력하세요.' });
        const title = cleanText(body.title || '', 100) || null;
        const roleIdsIn = Array.isArray(body.roleIds) ? body.roleIds.map(String) : [];
        const roleRows = roleIdsIn.length
          ? await pgPool.query(`SELECT id::text AS id FROM app_roles WHERE tenant_id=$1 AND scope='internal' AND id::text = ANY($2::text[])`, [tenantId, roleIdsIn])
          : { rows: [] };
        const roleIds = roleRows.rows.map(r => r.id);
        if (!roleIds.length) return sendJson(res, 400, { error: '역할을 하나 이상 골라 주세요.' });
        let advertiserIds = normalizeInviteScope(body.advertiserIds);
        // 범위가 좁혀진 관리자는 자기 범위 밖 광고주나 "전체 광고주"로 초대할 수 없습니다.
        if (requester.advertiserIds && advertiserIds === null) return sendJson(res, 403, { error: '전체 광고주 범위로 초대할 권한이 없습니다. 담당 광고주를 골라 주세요.' });
        if (advertiserIds) {
          if (advertiserIds.some(id => !canAccessAdvertiser(requester, id))) return sendJson(res, 403, { error: '접근 권한이 없는 광고주가 포함되어 있습니다.' });
          const adv = await pgPool.query(`SELECT id::text AS id FROM advertisers WHERE tenant_id=$1 AND id::text = ANY($2::text[])`, [tenantId, advertiserIds]);
          if (adv.rows.length !== advertiserIds.length) return sendJson(res, 400, { error: '광고주를 찾을 수 없습니다.' });
        }
        await freeRejectedSignup(tenantId, email);
        const existing = await pgPool.query('SELECT id, status, is_advertiser_account FROM app_users WHERE tenant_id=$1 AND lower(email)=lower($2)', [tenantId, email]);
        const prev = existing.rows[0];
        if (prev && (prev.status !== 'invited' || prev.is_advertiser_account)) {
          return sendJson(res, 409, { error: prev.is_advertiser_account ? '이 이메일은 광고주 포털 계정으로 이미 등록되어 있습니다.' : prev.status === 'pending' ? '이 이메일로 가입 신청이 들어와 있어요. 위의 가입 승인 대기에서 승인해 주세요.' : '이미 등록된 이메일입니다.' });
        }
        const { token, hash } = createInviteToken();
        const expiresAt = inviteExpiresAt();
        const inviter = requester.isOwner ? 'owner' : requester.id;
        let userId;
        if (prev) {
          await pgPool.query(`UPDATE app_users SET name=$2, title=$3, invite_token_hash=$4, invite_expires_at=$5, invited_by=$6, invited_at=now(), updated_at=now() WHERE id=$1`,
            [prev.id, name, title, hash, expiresAt, inviter]);
          userId = prev.id;
        } else {
          const ins = await pgPool.query(
            `INSERT INTO app_users (tenant_id, email, password_hash, name, title, status, invite_token_hash, invite_expires_at, invited_by, invited_at)
             VALUES ($1,$2,NULL,$3,$4,'invited',$5,$6,$7,now()) RETURNING id`,
            [tenantId, email, name, title, hash, expiresAt, inviter]);
          userId = ins.rows[0].id;
        }
        const prevMembership = prev ? (await pgPool.query('SELECT advertiser_ids FROM app_memberships WHERE user_id=$1', [userId])).rows[0] : null;
        await pgPool.query(
          `INSERT INTO app_memberships (tenant_id, user_id, role_ids, advertiser_ids) VALUES ($1,$2,$3,$4)
           ON CONFLICT (user_id) DO UPDATE SET role_ids = EXCLUDED.role_ids, advertiser_ids = EXCLUDED.advertiser_ids, updated_at = now()`,
          [tenantId, userId, roleIds, advertiserIds]);
        await logScopeChange({ targetUserId: userId, targetName: name, before: prevMembership ? (prevMembership.advertiser_ids ?? null) : [], after: advertiserIds ?? null, requester, via: 'invite' });
        const company = (await pgPool.query('SELECT name FROM tenants WHERE id=$1', [tenantId]).catch(() => ({ rows: [] }))).rows[0]?.name || 'HOWTOM';
        const mail = await sendInviteEmail({ to: email, name, companyName: company, url: inviteUrl(process.env.APP_PUBLIC_URL || 'https://app.howtom.co.kr', token), inviterName: requester.name });
        if (!mail.sent && mail.reason !== 'not_configured') console.warn('[팀원 초대] 메일 발송 실패:', mail.reason, mail.detail || '');
        addLog({ action: prev ? 'invite_reissued' : 'invite_created', email, targetUserId: userId, actorId: requester.id, emailSent: mail.sent });
        return sendJson(res, prev ? 200 : 201, { id: userId, email, invitePath: invitePath(token), expiresAt, emailSent: mail.sent, emailConfigured: inviteMailConfigured(), validDays: INVITE_VALID_DAYS });
      }

      // 초대 링크 다시 만들기(이전 링크는 바로 무효). 아직 수락 안 한 계정만.
      const inviteLinkMatch = pathname.match(/^\/api\/users\/([^/]+)\/invite-link$/);
      if (req.method === 'POST' && inviteLinkMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const target = await pgPool.query(`SELECT id, email, name, status FROM app_users WHERE id::text=$1 AND tenant_id=$2`, [inviteLinkMatch[1], tenantId]);
        const t = target.rows[0];
        if (!t) return sendJson(res, 404, { error: '팀원 계정을 찾을 수 없습니다.' });
        if (t.status !== 'invited') return sendJson(res, 409, { error: '이미 초대를 수락한 계정입니다.' });
        const { token, hash } = createInviteToken();
        const expiresAt = inviteExpiresAt();
        await pgPool.query(`UPDATE app_users SET invite_token_hash=$2, invite_expires_at=$3, invited_at=now(), updated_at=now() WHERE id=$1`, [t.id, hash, expiresAt]);
        const body = await readJson(req).catch(() => ({}));
        let emailSent = false;
        if (body.sendEmail) {
          const company = (await pgPool.query('SELECT name FROM tenants WHERE id=$1', [tenantId]).catch(() => ({ rows: [] }))).rows[0]?.name || 'HOWTOM';
          const mail = await sendInviteEmail({ to: t.email, name: t.name, companyName: company, url: inviteUrl(process.env.APP_PUBLIC_URL || 'https://app.howtom.co.kr', token), inviterName: requester.name });
          emailSent = mail.sent;
        }
        addLog({ action: 'invite_reissued', email: t.email, targetUserId: t.id, actorId: requester.id, emailSent });
        return sendJson(res, 200, { id: t.id, email: t.email, invitePath: invitePath(token), expiresAt, emailSent, emailConfigured: inviteMailConfigured(), validDays: INVITE_VALID_DAYS });
      }

      // 이 계정의 모든 로그인을 지금 끊기(계정은 그대로 사용 가능, 다시 로그인하면 됨).
      const signOutMatch = pathname.match(/^\/api\/users\/([^/]+)\/sign-out$/);
      if (req.method === 'POST' && signOutMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        if (signOutMatch[1] === requester.id) return sendJson(res, 400, { error: '내 계정은 여기서 로그아웃시킬 수 없어요.' });
        const upd = await pgPool.query(`UPDATE app_users SET session_revoked_at=now(), updated_at=now() WHERE id::text=$1 AND tenant_id=$2 AND is_owner=false RETURNING id, email`, [signOutMatch[1], tenantId]);
        if (!upd.rows.length) return sendJson(res, 404, { error: '팀원 계정을 찾을 수 없습니다.' });
        addLog({ action: 'sessions_revoked', email: upd.rows[0].email, targetUserId: upd.rows[0].id, actorId: requester.id });
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/users') {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const body = await readJson(req);
        const email = cleanText(body.email || '', 200).toLowerCase();
        const name = cleanText(body.name || '', 100);
        if (!email || !email.includes('@')) return sendJson(res, 400, { error: '올바른 이메일을 입력하세요.' });
        if (!name) return sendJson(res, 400, { error: '이름을 입력하세요.' });
        // 초기 비밀번호는 관리자가 직접 정해서 팀원에게 별도로 전달합니다(이메일 발송 인프라가
        // 아직 없어서, "초대 링크" 대신 이 방식을 씁니다 - 팀원은 로그인 후 설정에서 변경 가능).
        const initialPassword = String(body.initialPassword || '');
        if (!initialPassword || initialPassword.length < 8) return sendJson(res, 400, { error: '초기 비밀번호는 8자 이상이어야 합니다.' });
        try {
          const insert = await pgPool.query(
            `INSERT INTO app_users (tenant_id, email, password_hash, name, title, department, status)
             VALUES ($1,$2,$3,$4,$5,$6,'active') RETURNING id, email, name, title, department, status, is_owner, created_at, updated_at`,
            [tenantId, email, hashUserPassword(initialPassword), name, cleanText(body.title || '', 100) || null, cleanText(body.department || '', 100) || null]
          );
          const user = insert.rows[0];
          if (Array.isArray(body.roleIds) && body.roleIds.length) {
            await pgPool.query(
              `INSERT INTO app_memberships (tenant_id, user_id, role_ids, advertiser_ids) VALUES ($1,$2,$3,$4)`,
              [tenantId, user.id, body.roleIds, body.advertiserIds || null]
            );
            await logScopeChange({ targetUserId: user.id, targetName: user.name, before: [], after: body.advertiserIds || null, requester, via: 'invite' });
          }
          return sendJson(res, 201, user);
        } catch (error) {
          if (String(error?.message || '').includes('duplicate')) return sendJson(res, 409, { error: '이미 등록된 이메일입니다.' });
          throw error;
        }
      }

      if (req.method === 'PATCH' && detailMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const targetId = detailMatch[1];


        const body = await readJson(req);
        const sets = []; const params = [targetId, tenantId];
        const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (body.name !== undefined) set('name', cleanText(body.name, 100));
        if (body.title !== undefined) set('title', cleanText(body.title || '', 100) || null);
        if (body.department !== undefined) set('department', cleanText(body.department || '', 100) || null);
        if (body.status !== undefined) {
          // 관리 화면에서 바꿀 수 있는 상태는 활성/사용 중지뿐입니다(초대·가입 신청 상태는 각 흐름에서만 바뀜).
          if (!MANAGEABLE_STATUSES.includes(body.status)) return sendJson(res, 400, { error: '바꿀 수 없는 상태입니다.' });
          if (targetId === requester.id && body.status === 'disabled') return sendJson(res, 400, { error: '내 계정은 사용 중지할 수 없어요.' });
          const cur = await pgPool.query('SELECT status FROM app_users WHERE id::text=$1 AND tenant_id=$2', [targetId, tenantId]);
          if (!cur.rows.length) return sendJson(res, 404, { error: '팀원 계정을 찾을 수 없습니다.' });
          if (!['active', 'disabled'].includes(cur.rows[0].status)) return sendJson(res, 409, { error: '초대 중이거나 가입 신청 중인 계정은 여기서 상태를 바꿀 수 없어요.' });
          set('status', body.status);
          // 사용 중지(퇴사 등)하면 그 순간까지 발급된 로그인을 모두 끊습니다.
          if (body.status === 'disabled') sets.push('session_revoked_at = now()');
        }
        if (body.newPassword) {
          if (String(body.newPassword).length < 8) return sendJson(res, 400, { error: '비밀번호는 8자 이상이어야 합니다.' });
          set('password_hash', hashUserPassword(String(body.newPassword)));
          sets.push('session_revoked_at = now()');
        }
        if (sets.length) {
          const upd = await pgPool.query(`UPDATE app_users SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND tenant_id = $2 AND is_owner = false RETURNING id`, params);
          if (!upd.rows.length) return sendJson(res, 404, { error: '팀원 계정을 찾을 수 없거나 수정할 수 없는 계정입니다.' });
          if (body.newPassword) await removeKakaoLoginLink(tenantId, targetId);
          if (body.status !== undefined) addLog({ action: body.status === 'disabled' ? 'user_disabled' : 'user_enabled', targetUserId: targetId, actorId: requester.id });
        }
        if (body.roleIds !== undefined || body.advertiserIds !== undefined) {
          // 광고주 계정은 항상 자기 광고주 1곳만 봅니다. "전체 광고주"(null)나 빈 범위, 여러 광고주로
          // 바꾸지 못하게 막습니다(관리자 화면에서 실수로 전체 보기로 넓어지는 것 방지).
          const target = await pgPool.query('SELECT is_advertiser_account FROM app_users WHERE id = $1 AND tenant_id = $2', [targetId, tenantId]);
          if (!target.rows.length) return sendJson(res, 404, { error: '팀원 계정을 찾을 수 없습니다.' });
          if (target.rows[0].is_advertiser_account && body.advertiserIds !== undefined) {
            if (!validAdvertiserAccountScope(body.advertiserIds)) return sendJson(res, 400, { error: ADVERTISER_ACCOUNT_SCOPE_ERROR });
            const adv = await pgPool.query('SELECT 1 FROM advertisers WHERE id::text = $1 AND tenant_id = $2', [String(body.advertiserIds[0]), tenantId]);
            if (!adv.rows.length) return sendJson(res, 400, { error: '광고주를 찾을 수 없습니다.' });
          }
          const existing = await pgPool.query('SELECT role_ids, advertiser_ids FROM app_memberships WHERE user_id = $1', [targetId]);
          const roleIds = body.roleIds !== undefined ? body.roleIds : (existing.rows[0]?.role_ids || []);
          const advertiserIds = body.advertiserIds !== undefined ? body.advertiserIds : (existing.rows[0]?.advertiser_ids ?? null);
          await pgPool.query(
            `INSERT INTO app_memberships (tenant_id, user_id, role_ids, advertiser_ids) VALUES ($1,$2,$3,$4)
             ON CONFLICT (user_id) DO UPDATE SET role_ids = EXCLUDED.role_ids, advertiser_ids = EXCLUDED.advertiser_ids, updated_at = now()`,
            [tenantId, targetId, roleIds, advertiserIds]
          );
          if (body.advertiserIds !== undefined) {
            const nameRow = await pgPool.query('SELECT name FROM app_users WHERE id = $1 AND tenant_id = $2', [targetId, tenantId]);
            await logScopeChange({ targetUserId: targetId, targetName: nameRow.rows[0]?.name, before: existing.rows[0] ? (existing.rows[0].advertiser_ids ?? null) : [], after: advertiserIds ?? null, requester });
          }
        }
        return sendJson(res, 200, { ok: true });
      }

      // ── 회원가입 승인/거절 (status='pending'인 계정만 대상) ──────────────
      // 여기서는 회사 직원으로 승인합니다. 역할과 담당 광고주 범위를 반드시 직접 골라야 하고,
      // "전체 광고주"도 allAdvertisers:true로 명시해야 합니다(빈 범위가 조용히 전체가 되지 않게).
      // 광고주 측 사람은 광고주 계정으로 승인합니다: POST /api/advertiser-accounts/signups/:id/approve
      const approveMatch = pathname.match(/^\/api\/users\/([^/]+)\/approve$/);
      if (approveMatch && req.method === 'POST') {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const targetId = approveMatch[1]; const body = await readJson(req);
        const cur = await pgPool.query('SELECT status, name, is_advertiser_account FROM app_users WHERE id::text=$1 AND tenant_id=$2', [targetId, tenantId]);
        if (!cur.rows.length) return sendJson(res, 404, { error: '가입 신청을 찾을 수 없습니다.' });
        if (cur.rows[0].status !== 'pending') return sendJson(res, 409, { error: '이미 처리된 가입 신청입니다.' });
        if (cur.rows[0].is_advertiser_account) return sendJson(res, 400, { error: '광고주 계정 신청은 광고주 계정으로 승인해 주세요.' });
        const roleIdsIn = cleanRoleIds(body.roleIds);
        const roleRows = roleIdsIn.length
          ? await pgPool.query(`SELECT id::text AS id FROM app_roles WHERE tenant_id=$1 AND scope='internal' AND id::text = ANY($2::text[])`, [tenantId, roleIdsIn])
          : { rows: [] };
        const roleIds = roleRows.rows.map(r => r.id);
        if (!roleIds.length) return sendJson(res, 400, { error: ROLE_REQUIRED_ERROR });
        const scope = planStaffApprovalScope(body, { requesterAdvertiserIds: requester.advertiserIds || null, canAccess: id => canAccessAdvertiser(requester, id) });
        if (!scope.ok) return sendJson(res, scope.status, { error: scope.error });
        if (scope.advertiserIds) {
          const adv = await pgPool.query(`SELECT id::text AS id FROM advertisers WHERE tenant_id=$1 AND id::text = ANY($2::text[])`, [tenantId, scope.advertiserIds]);
          if (adv.rows.length !== scope.advertiserIds.length) return sendJson(res, 400, { error: '광고주를 찾을 수 없습니다.' });
        }
        const client = await pgPool.connect();
        try {
          await client.query('BEGIN');
          const upd = await client.query(`UPDATE app_users SET status='active', updated_at=now() WHERE id::text=$1 AND tenant_id=$2 AND status='pending' AND is_advertiser_account=false RETURNING id`, [targetId, tenantId]);
          if (!upd.rows.length) { await client.query('ROLLBACK'); return sendJson(res, 409, { error: '이미 처리된 가입 신청입니다.' }); }
          await client.query(
            `INSERT INTO app_memberships (tenant_id, user_id, role_ids, advertiser_ids) VALUES ($1,$2,$3,$4)
             ON CONFLICT (user_id) DO UPDATE SET role_ids = EXCLUDED.role_ids, advertiser_ids = EXCLUDED.advertiser_ids, updated_at = now()`,
            [tenantId, upd.rows[0].id, roleIds, scope.advertiserIds]
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        await logScopeChange({ targetUserId: targetId, targetName: cur.rows[0].name, before: [], after: scope.advertiserIds, requester, via: 'signup' });
        addLog({ action: 'signup_approved', targetUserId: targetId, kind: 'staff', actorId: requester.id, actorName: actorNameOf(requester), result: 'success' });
        return sendJson(res, 200, { ok: true });
      }
      const rejectMatch = pathname.match(/^\/api\/users\/([^/]+)\/reject$/);
      if (rejectMatch && req.method === 'POST') {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const targetId = rejectMatch[1];
        const cur = await pgPool.query('SELECT status FROM app_users WHERE id=$1 AND tenant_id=$2', [targetId, tenantId]);
        if (!cur.rows.length) return sendJson(res, 404, { error: '가입 신청을 찾을 수 없습니다.' });
        if (cur.rows[0].status !== 'pending') return sendJson(res, 409, { error: '이미 처리된 가입 신청입니다.' });
        await pgPool.query(`UPDATE app_users SET status='rejected', updated_at=now() WHERE id=$1 AND tenant_id=$2`, [targetId, tenantId]);
        addLog({ action: 'signup_rejected', targetUserId: targetId, actorId: requester.id, actorName: actorNameOf(requester), result: 'success' });
        return sendJson(res, 200, { ok: true });
      }

      // ── 비밀번호 재설정 요청함은 /api/users 접두사가 아니라서 이 블록 밖(아래)에
      // 별도의 독립된 pathname 블록으로 옮겼습니다 - 여기 있으면 절대 도달하지 못합니다.

      if (req.method === 'DELETE' && detailMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        if (detailMatch[1] === requester.id) return sendJson(res, 400, { error: '내 계정은 삭제할 수 없어요.' });
        await pgPool.query('DELETE FROM app_users WHERE id = $1 AND tenant_id = $2 AND is_owner = false', [detailMatch[1], tenantId]);
        addLog({ action: 'user_deleted', targetUserId: detailMatch[1], actorId: requester.id });
        return sendJson(res, 200, { ok: true });
      }
    }

    // ── 비밀번호 재설정 요청함 (관리자 전용, 이메일 미연동이라 여기서 직접 처리) ──
    if (pathname.startsWith('/api/password-reset-requests')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      if (req.method === 'GET' && pathname === '/api/password-reset-requests') {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const rows = await pgPool.query(`SELECT * FROM password_reset_requests WHERE tenant_id=$1 ORDER BY requested_at DESC LIMIT 200`, [tenantId]);
        return sendJson(res, 200, { items: rows.rows });
      }
      const resolveResetMatch = pathname.match(/^\/api\/password-reset-requests\/([^/]+)\/resolve$/);
      if (resolveResetMatch && req.method === 'POST') {
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const requestId = resolveResetMatch[1]; const body = await readJson(req);
        const reqRow = await pgPool.query('SELECT user_id FROM password_reset_requests WHERE id=$1 AND tenant_id=$2', [requestId, tenantId]);
        if (!reqRow.rows.length) return sendJson(res, 404, { error: '요청을 찾을 수 없습니다.' });
        // 여기서 바로 새 비밀번호를 지정할 수 있게 해서, 관리자가 이 화면 하나에서 요청
        // 확인과 재설정을 한 번에 끝낼 수 있습니다(다른 화면으로 옮겨가지 않아도 됨).
        if (body.newPassword) {
          if (String(body.newPassword).length < 8) return sendJson(res, 400, { error: '비밀번호는 8자 이상이어야 합니다.' });
          if (!reqRow.rows[0].user_id) return sendJson(res, 400, { error: '이 요청에 연결된 계정을 찾을 수 없어 비밀번호를 바꿀 수 없습니다. 계정이 실제로 존재하는지 이메일을 다시 확인해주세요.' });
          await pgPool.query('UPDATE app_users SET password_hash=$2, session_revoked_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$3 AND is_owner=false', [reqRow.rows[0].user_id, hashUserPassword(String(body.newPassword)), tenantId]);
          await removeKakaoLoginLink(tenantId, reqRow.rows[0].user_id);
        }
        await pgPool.query(`UPDATE password_reset_requests SET status='resolved', resolved_at=now() WHERE id=$1`, [requestId]);
        return sendJson(res, 200, { ok: true });
      }
    }
    // ── 홈페이지(howtom.co.kr) 상담 신청함 ─────────────────────────────
    // 홈페이지 서비스(homepage/server.mjs)가 같은 DB의 homepage_inquiries 테이블에 저장한
    // 무료 광고 진단 신청을 설정 > 홈페이지 문의 화면에서 보고 처리 상태를 바꿉니다.
    if (pathname.startsWith('/api/homepage-inquiries')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (denyUnlessPermitted(res, requester, 'settings.manage')) return true;
      // 홈페이지에 아직 신청이 한 건도 없으면 테이블이 없을 수 있어 여기서도 만들어 둡니다.
      await pgPool.query(`CREATE TABLE IF NOT EXISTS homepage_inquiries (
        id BIGSERIAL PRIMARY KEY, company TEXT NOT NULL, phone TEXT NOT NULL, budget TEXT, message TEXT,
        ip TEXT, user_agent TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
      await pgPool.query(`ALTER TABLE homepage_inquiries
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'new',
        ADD COLUMN IF NOT EXISTS memo TEXT,
        ADD COLUMN IF NOT EXISTS handled_by TEXT,
        ADD COLUMN IF NOT EXISTS handled_at TIMESTAMPTZ`);
      if (req.method === 'GET' && pathname === '/api/homepage-inquiries') {
        const rows = await pgPool.query(
          `SELECT id::text AS id, company, phone, budget, message, status, memo, handled_by, handled_at, created_at
             FROM homepage_inquiries ORDER BY created_at DESC LIMIT 500`);
        return sendJson(res, 200, { items: rows.rows });
      }
      const inquiryMatch = pathname.match(/^\/api\/homepage-inquiries\/(\d+)$/);
      if (inquiryMatch && req.method === 'PATCH') {
        const body = await readJson(req);
        const allowed = ['new', 'contacted', 'done', 'spam'];
        const status = body.status === undefined ? null : String(body.status);
        if (status !== null && !allowed.includes(status)) return sendJson(res, 400, { error: '알 수 없는 처리 상태입니다.' });
        const memo = body.memo === undefined ? null : String(body.memo).slice(0, 2000);
        const by = String(requester.name || requester.email || '').slice(0, 100);
        const result = await pgPool.query(
          `UPDATE homepage_inquiries SET
             status = COALESCE($2, status),
             memo = CASE WHEN $3::boolean THEN $4 ELSE memo END,
             handled_by = $5, handled_at = now()
           WHERE id = $1
           RETURNING id::text AS id, company, phone, budget, message, status, memo, handled_by, handled_at, created_at`,
          [inquiryMatch[1], status, body.memo !== undefined, memo, by]);
        if (!result.rows.length) return sendJson(res, 404, { error: '문의를 찾을 수 없습니다.' });
        return sendJson(res, 200, result.rows[0]);
      }
      if (inquiryMatch && req.method === 'DELETE') {
        await pgPool.query('DELETE FROM homepage_inquiries WHERE id = $1', [inquiryMatch[1]]);
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }
    // ── 광고주 포털 계정 관리 (내부 직원이 광고주에게 발급) ──────────────
    // ── 광고주별 HOWTOM 내부 담당자(팀원) - 서버 저장, 팀 전체 공유 ──────────
    if (pathname === '/api/advertiser-managers') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (requester.isAdvertiserAccount) return sendJson(res, 403, { error: '내부 담당자 정보는 HOWTOM 팀원만 볼 수 있습니다.' });
      const tenantId = await getCurrentTenantId();
      const q = new URL(req.url, 'http://x').searchParams;

      if (req.method === 'GET') {
        const advertiserId = cleanText(q.get('advertiserId') || '', 120);
        if (advertiserId) {
          if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
          const members = await pgPool.query(
            `SELECT u.id, u.name, u.email, u.title, u.status, m.advertiser_ids,
                    am.user_id IS NOT NULL AS assigned, COALESCE(am.is_primary, false) AS is_primary
               FROM app_users u
               JOIN app_memberships m ON m.user_id = u.id
               LEFT JOIN advertiser_managers am ON am.user_id = u.id AND am.advertiser_id = $2
              WHERE u.tenant_id = $1 AND u.is_advertiser_account = false AND u.status IN ('active','invited')
              ORDER BY am.is_primary DESC NULLS LAST, (am.user_id IS NULL), u.name`,
            [tenantId, advertiserId]
          );
          const items = members.rows.map(r => ({
            id: r.id, name: r.name, email: r.email, title: r.title, status: r.status,
            assigned: r.assigned, isPrimary: r.is_primary,
            scope: r.advertiser_ids === null ? 'all' : 'some',
            coversAdvertiser: memberCoversAdvertiser(r.advertiser_ids, advertiserId),
          }));
          return sendJson(res, 200, {
            items,
            canEdit: hasPermission(requester, 'advertisers.manage'),
            canWidenScope: hasPermission(requester, 'admin.users.manage'),
          });
        }
        // 광고주 목록 등에서 쓰는 전체 지정 요약(볼 수 있는 광고주만).
        const all = await pgPool.query(
          `SELECT am.advertiser_id, am.user_id, am.is_primary, u.name
             FROM advertiser_managers am JOIN app_users u ON u.id = am.user_id
            WHERE am.tenant_id = $1 AND u.status IN ('active','invited')
            ORDER BY am.is_primary DESC, u.name`,
          [tenantId]
        );
        return sendJson(res, 200, { items: all.rows.filter(r => canAccessAdvertiser(requester, r.advertiser_id)).map(r => ({ advertiserId: r.advertiser_id, userId: r.user_id, name: r.name, isPrimary: r.is_primary })) });
      }

      if (req.method === 'PUT') {
        if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
        const body = await readJson(req);
        const advertiserId = cleanText(body.advertiserId || '', 120);
        const userId = cleanText(body.userId || '', 120);
        if (!advertiserId || !userId) return sendJson(res, 400, { error: 'advertiserId와 userId가 필요합니다.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const adv = await pgPool.query('SELECT id FROM advertisers WHERE id::text = $1 AND tenant_id = $2', [advertiserId, tenantId]);
        if (!adv.rows[0]) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
        const assigned = body.assigned !== false;
        if (!assigned) {
          await pgPool.query('DELETE FROM advertiser_managers WHERE tenant_id=$1 AND advertiser_id=$2 AND user_id::text=$3', [tenantId, advertiserId, userId]);
          addLog({ action: 'advertiser_manager_removed', advertiserId, targetUserId: userId, actorId: requester.id, actorName: actorNameOf(requester) });
          return sendJson(res, 200, { ok: true });
        }
        const targetRow = await pgPool.query(
          `SELECT u.id, u.status, u.is_advertiser_account, m.advertiser_ids FROM app_users u JOIN app_memberships m ON m.user_id = u.id WHERE u.id::text = $1 AND u.tenant_id = $2`,
          [userId, tenantId]
        );
        const target = targetRow.rows[0];
        const plan = planManagerAssignment({ target, advertiserId, requesterCanManageUsers: hasPermission(requester, 'admin.users.manage') });
        if (!plan.ok) return sendJson(res, plan.status, { error: plan.error });
        const client = await pgPool.connect();
        try {
          await client.query('BEGIN');
          if (plan.widenScope) {
            await client.query('UPDATE app_memberships SET advertiser_ids = $2::uuid[], updated_at = now() WHERE user_id = $1', [target.id, addAdvertiserToScope(target.advertiser_ids, advertiserId)]);
          }
          if (body.isPrimary === true) {
            await client.query('UPDATE advertiser_managers SET is_primary = false WHERE tenant_id=$1 AND advertiser_id=$2', [tenantId, advertiserId]);
          }
          await client.query(
            `INSERT INTO advertiser_managers (tenant_id, advertiser_id, user_id, is_primary, assigned_by)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (advertiser_id, user_id) DO UPDATE SET is_primary = CASE WHEN $6::boolean IS NULL THEN advertiser_managers.is_primary ELSE EXCLUDED.is_primary END`,
            [tenantId, advertiserId, target.id, body.isPrimary === true, String(requester.id), typeof body.isPrimary === 'boolean' ? body.isPrimary : null]
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        addLog({ action: 'advertiser_manager_assigned', advertiserId, targetUserId: target.id, actorId: requester.id, actorName: actorNameOf(requester), scopeWidened: plan.widenScope });
        return sendJson(res, 200, { ok: true, scopeWidened: plan.widenScope });
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }
    // ── 광고주 > 활동 기록: 권한·담당자·계약(승인)·연동 변경, 서버 activity_logs(추가만 가능)에서 읽기 ──
    // 회사 직원(광고주 보기/관리 권한)만, 볼 수 있는 광고주 것만 보여줍니다. 광고주 포털 계정은 볼 수 없습니다.
    if (req.method === 'GET' && pathname === '/api/advertiser-activity') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (requester.isAdvertiserAccount || !(hasPermission(requester, 'advertisers.view') || hasPermission(requester, 'advertisers.manage'))) {
        return sendJson(res, 403, { error: '활동 기록을 볼 권한이 없습니다.' });
      }
      const q = new URL(req.url, 'http://x').searchParams;
      const advertiserId = cleanText(q.get('advertiserId') || '', 120);
      if (!advertiserId) return sendJson(res, 400, { error: 'advertiserId가 필요합니다.' });
      if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
      const tenantId = await getCurrentTenantId();
      const adv = await pgPool.query('SELECT id FROM advertisers WHERE id::text = $1 AND tenant_id = $2', [advertiserId, tenantId]);
      if (!adv.rows[0]) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      const r = await pgPool.query(ADVERTISER_ACTIVITY_SQL, [tenantId, ADVERTISER_ACTIVITY_ACTIONS, advertiserId, parseBeforeId(q.get('before')), ACTIVITY_PAGE_SIZE + 1]);
      const rows = r.rows.slice(0, ACTIVITY_PAGE_SIZE);
      const ids = userIdsInActivity(rows);
      const names = { owner: ADMIN_USER.name || '대표 계정' };
      if (ids.length) {
        const u = await pgPool.query('SELECT id::text AS id, name, email FROM app_users WHERE tenant_id = $1 AND id::text = ANY($2::text[])', [tenantId, ids]);
        for (const row of u.rows) names[row.id] = row.name || row.email || '';
      }
      const items = rows.map(row => describeAdvertiserActivity(row, { viewerAdvertiserId: advertiserId, names }));
      return sendJson(res, 200, { items, nextBefore: r.rows.length > ACTIVITY_PAGE_SIZE ? items[items.length - 1].id : null });
    }
    // ── 광고주 > 승인 요청: 서버 저장(광고주별). 지우지 않고 상태만 바꿉니다. ──
    // 보기: 광고주 보기/관리 권한이 있는 직원(볼 수 있는 광고주 것만), 그리고 그 광고주의 포털 계정(자기 광고주 것만).
    // 만들기: 광고주 관리 권한이 있는 직원. 승인·수정 요청: 광고주 관리 권한 직원 또는 그 광고주의 포털 계정.
    if (pathname === '/api/advertiser-approvals' || pathname.startsWith('/api/advertiser-approvals/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const isAdvertiser = Boolean(requester.isAdvertiserAccount);
      if (!isAdvertiser && !(hasPermission(requester, 'advertisers.view') || hasPermission(requester, 'advertisers.manage'))) {
        return sendJson(res, 403, { error: '승인 요청을 볼 권한이 없습니다.' });
      }
      await ensureAdvertiserApprovalsTable();
      const tenantId = await getCurrentTenantId();
      const canManage = !isAdvertiser && hasPermission(requester, 'advertisers.manage');
      const canDecide = canManage || isAdvertiser;
      if (req.method === 'GET' && pathname === '/api/advertiser-approvals') {
        const q = new URL(req.url, 'http://x').searchParams;
        const advertiserId = cleanText(q.get('advertiserId') || '', 120);
        if (!advertiserId) return sendJson(res, 400, { error: 'advertiserId가 필요합니다.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const r = await pgPool.query(
          `SELECT * FROM advertiser_approval_requests WHERE tenant_id = $1 AND advertiser_id::text = $2
           ORDER BY (status = 'pending') DESC, created_at DESC LIMIT $3`,
          [tenantId, advertiserId, APPROVAL_LIST_LIMIT]
        );
        return sendJson(res, 200, { items: r.rows.map(approvalRowToJson), canManage, canDecide, isAdvertiser });
      }
      if (req.method === 'POST' && pathname === '/api/advertiser-approvals') {
        if (!canManage) return sendJson(res, 403, { error: '승인 요청을 만들 권한이 없습니다.' });
        const parsed = parseApprovalCreate(await readJson(req));
        if (parsed.error) return sendJson(res, 400, { error: parsed.error });
        const { advertiserId, title, targetType, note } = parsed.value;
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const adv = await pgPool.query('SELECT id FROM advertisers WHERE id::text = $1 AND tenant_id = $2', [advertiserId, tenantId]);
        if (!adv.rows[0]) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
        const actorName = actorNameOf(requester) || '';
        const ins = await pgPool.query(
          `INSERT INTO advertiser_approval_requests (tenant_id, advertiser_id, target_type, title, note, requested_by, requested_by_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [tenantId, adv.rows[0].id, targetType, title, note, userKeyOf(requester), actorName || null]
        );
        await addLog({ action: 'advertiser_approval_requested', advertiserId: String(adv.rows[0].id), approvalId: String(ins.rows[0].id), approvalTitle: title, targetLabel: APPROVAL_TARGET_LABEL[targetType] || targetType, actorId: requester.id, actorName });
        // 광고주 포털 계정(알림을 켠 브라우저)에 새 요청을 알려요. 실패해도 등록은 그대로예요.
        advertiserAccountKeys(tenantId, String(adv.rows[0].id)).then(keys => notifyUsers(tenantId, keys, {
          title: '확인 요청이 왔어요', body: `${APPROVAL_TARGET_LABEL[targetType] || '자료'} · ${title}`, url: '/advertisers/approvals',
        })).catch(() => {});
        return sendJson(res, 201, approvalRowToJson(ins.rows[0]));
      }
      const approvalMatch = pathname.match(/^\/api\/advertiser-approvals\/([0-9a-fA-F-]{36})$/);
      if (req.method === 'PATCH' && approvalMatch) {
        if (!canDecide) return sendJson(res, 403, { error: '승인 요청을 처리할 권한이 없습니다.' });
        const approvalId = approvalMatch[1];
        const existing = await pgPool.query('SELECT * FROM advertiser_approval_requests WHERE id = $1 AND tenant_id = $2', [approvalId, tenantId]);
        const current = existing.rows[0];
        if (!current) return sendJson(res, 404, { error: '승인 요청을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(requester, String(current.advertiser_id))) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const parsed = parseApprovalDecision(await readJson(req), current.status);
        if (parsed.error) return sendJson(res, parsed.conflict ? 409 : 400, { error: parsed.error });
        const actorName = actorNameOf(requester) || '';
        // 확인 대기일 때만 바꿔서, 두 사람이 동시에 눌러도 한 번만 처리돼요.
        const upd = await pgPool.query(
          `UPDATE advertiser_approval_requests
           SET status = $3, decision_note = $4, decided_by = $5, decided_by_name = $6, decided_at = now(), updated_at = now()
           WHERE id = $1 AND tenant_id = $2 AND status = 'pending' RETURNING *`,
          [approvalId, tenantId, parsed.value.status, parsed.value.decisionNote, String(requester.id), actorName || null]
        );
        if (!upd.rows[0]) return sendJson(res, 409, { error: '이미 처리된 요청이에요. 화면을 새로 고쳐 주세요.' });
        await addLog({
          action: parsed.value.status === 'approved' ? 'advertiser_approval_approved' : 'advertiser_approval_revision_requested',
          advertiserId: String(current.advertiser_id), approvalId, approvalTitle: current.title,
          targetLabel: APPROVAL_TARGET_LABEL[current.target_type] || current.target_type,
          decisionNote: parsed.value.decisionNote || '', actorId: requester.id, actorName, byAdvertiser: isAdvertiser,
        });
        // 광고주가 답하면 요청을 올린 직원과 이 광고주의 내부 담당자에게 알려요.
        if (isAdvertiser) {
          pgPool.query('SELECT user_id::text AS key FROM advertiser_managers WHERE tenant_id = $1 AND advertiser_id = $2', [tenantId, current.advertiser_id])
            .then(m => notifyUsers(tenantId, [current.requested_by, ...m.rows.map(x => x.key)].filter(Boolean), {
              title: parsed.value.status === 'approved' ? '광고주가 승인했어요' : '광고주가 수정을 요청했어요',
              body: [current.title, parsed.value.decisionNote].filter(Boolean).join(' · '), url: '/advertisers/approvals',
            }, userKeyOf(requester)))
            .catch(() => {});
        }
        return sendJson(res, 200, approvalRowToJson(upd.rows[0]));
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }
    // ── 자산 보관함: 서버 저장(목록 asset_items, 파일 asset_files, 폴더 asset_folders) ──
    // 회사 직원(전체 광고주 담당·대표)만 씁니다. 일부 광고주만 맡은 계정·광고주 계정은 못 써요(공통 자료가 섞여 있어서).
    if (pathname === '/api/assets' || pathname.startsWith('/api/assets/') || pathname === '/api/asset-folders' || pathname.startsWith('/api/asset-folders/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!isCompanyStaff(requester)) return sendJson(res, 403, { error: '자산 보관함은 회사 직원만 쓸 수 있어요.', code: 'ASSET_STAFF_ONLY' });
      await ensureAssetLibraryTables();
      const tenantId = await getCurrentTenantId();
      const me = userKeyOf(requester);
      if (req.method === 'GET' && pathname === '/api/assets') {
        const [items, folders, files] = await Promise.all([
          pgPool.query('SELECT data FROM asset_items WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId]),
          pgPool.query('SELECT data FROM asset_folders WHERE tenant_id = $1 ORDER BY updated_at DESC', [tenantId]),
          pgPool.query('SELECT asset_id FROM asset_files WHERE tenant_id = $1', [tenantId]),
        ]);
        return sendJson(res, 200, { items: items.rows.map(r => r.data), folders: folders.rows.map(r => r.data), fileIds: files.rows.map(r => r.asset_id) });
      }
      const upsertAssets = async (rows) => {
        const values = [];
        for (const raw of rows) {
          const n = normalizeAsset(raw);
          if (n.error) return { error: n.error };
          values.push(n.value);
        }
        for (const v of values) {
          await pgPool.query(
            `INSERT INTO asset_items (tenant_id, asset_id, advertiser_id, data, created_by) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (tenant_id, asset_id) DO UPDATE SET advertiser_id = EXCLUDED.advertiser_id, data = EXCLUDED.data, updated_at = now()`,
            [tenantId, v.assetId, v.advertiserId, JSON.stringify(v.data), me]);
        }
        return { count: values.length };
      };
      if (req.method === 'POST' && pathname === '/api/assets/bulk') {
        const body = await readJson(req);
        const rows = Array.isArray(body?.items) ? body.items : [];
        if (rows.length > ASSET_BULK_MAX) return sendJson(res, 400, { error: `한 번에 ${ASSET_BULK_MAX}개까지 저장할 수 있어요.` });
        const r = await upsertAssets(rows);
        if (r.error) return sendJson(res, 400, { error: r.error });
        const removeIds = (Array.isArray(body?.removeIds) ? body.removeIds : []).filter(isAssetId).slice(0, ASSET_BULK_MAX);
        if (removeIds.length) {
          // 완전 삭제: 그 자료의 공유도 같이 풀려요(활동 기록에 남김).
          const shares = await pgPool.query(`SELECT s.advertiser_id::text AS advertiser_id, s.asset_id, i.data->>'name' AS name, i.data->>'assetType' AS type
            FROM asset_shares s LEFT JOIN asset_items i ON i.tenant_id = s.tenant_id AND i.asset_id = s.asset_id WHERE s.tenant_id = $1 AND s.asset_id = ANY($2::text[])`, [tenantId, removeIds]);
          await pgPool.query('DELETE FROM asset_shares WHERE tenant_id = $1 AND asset_id = ANY($2::text[])', [tenantId, removeIds]);
          await pgPool.query('DELETE FROM asset_files WHERE tenant_id = $1 AND asset_id = ANY($2::text[])', [tenantId, removeIds]);
          await pgPool.query('DELETE FROM asset_items WHERE tenant_id = $1 AND asset_id = ANY($2::text[])', [tenantId, removeIds]);
          for (const sh of shares.rows) await addLog({ action: 'asset_unshared', advertiserId: sh.advertiser_id, assetId: sh.asset_id, assetName: sh.name || sh.asset_id, assetTypeLabel: ASSET_TYPE_LABEL[sh.type] || '', reason: 'asset_deleted', actorId: requester.id, actorName: actorNameOf(requester) });
        }
        return sendJson(res, 200, { ok: true, saved: r.count, removed: removeIds.length });
      }
      const fileMatch = pathname.match(/^\/api\/assets\/([^/]+)\/file$/);
      if (fileMatch) {
        const assetId = decodeURIComponent(fileMatch[1]);
        if (!isAssetId(assetId)) return sendJson(res, 400, { error: '자산 ID가 올바르지 않습니다.' });
        if (req.method === 'PUT') {
          const exists = await pgPool.query('SELECT 1 FROM asset_items WHERE tenant_id = $1 AND asset_id = $2', [tenantId, assetId]);
          if (!exists.rows[0]) return sendJson(res, 404, { error: '자산을 먼저 저장해 주세요.' });
          let buffer;
          try { buffer = await readRawBody(req, ASSET_FILE_MAX_BYTES); }
          catch (e) { if (e?.code === 'TOO_BIG') return sendJson(res, 413, { error: '파일 하나는 20MB까지 서버에 저장할 수 있어요.', code: 'ASSET_FILE_TOO_BIG' }); throw e; }
          if (!buffer.length) return sendJson(res, 400, { error: '파일이 비어 있어요.' });
          const name = cleanText(decodeURIComponent(String(req.headers['x-file-name'] || '')), 300) || assetId;
          const mime = cleanText(String(req.headers['content-type'] || ''), 120) || 'application/octet-stream';
          await pgPool.query(
            `INSERT INTO asset_files (tenant_id, asset_id, name, mime, size, data) VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (tenant_id, asset_id) DO UPDATE SET name = EXCLUDED.name, mime = EXCLUDED.mime, size = EXCLUDED.size, data = EXCLUDED.data, created_at = now()`,
            [tenantId, assetId, name, mime, buffer.length, buffer]);
          return sendJson(res, 200, { ok: true, size: buffer.length });
        }
        if (req.method === 'GET') {
          const f = await pgPool.query('SELECT name, mime, data FROM asset_files WHERE tenant_id = $1 AND asset_id = $2', [tenantId, assetId]);
          if (!f.rows[0]) return sendJson(res, 404, { error: '서버에 파일이 없어요.' });
          res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/octet-stream', 'X-File-Mime': encodeURIComponent(f.rows[0].mime || ''), 'Content-Disposition': contentDisposition(f.rows[0].name) });
          res.end(f.rows[0].data);
          return true;
        }
      }
      if (req.method === 'POST' && pathname === '/api/asset-folders/bulk') {
        const body = await readJson(req);
        const rows = Array.isArray(body?.items) ? body.items : [];
        if (rows.length > ASSET_BULK_MAX) return sendJson(res, 400, { error: `한 번에 ${ASSET_BULK_MAX}개까지 저장할 수 있어요.` });
        const values = [];
        for (const raw of rows) { const n = normalizeFolder(raw); if (n.error) return sendJson(res, 400, { error: n.error }); values.push(n.value); }
        for (const v of values) {
          await pgPool.query(`INSERT INTO asset_folders (tenant_id, folder_id, data) VALUES ($1,$2,$3)
            ON CONFLICT (tenant_id, folder_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [tenantId, v.folderId, JSON.stringify(v.data)]);
        }
        const removeIds = (Array.isArray(body?.removeIds) ? body.removeIds : []).filter(isAssetId).slice(0, ASSET_BULK_MAX);
        if (removeIds.length) await pgPool.query('DELETE FROM asset_folders WHERE tenant_id = $1 AND folder_id = ANY($2::text[])', [tenantId, removeIds]);
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 404, { error: '없는 주소예요.' });
    }
    // ── 공유 자료: 광고주에게 자산 보관함의 자료를 공유(관계만, 파일 복제 없음) ──
    // 보기: 그 광고주를 볼 수 있는 직원(광고주 보기/관리 권한)과 그 광고주의 포털 계정.
    // 공유·해제: 광고주 관리 권한이 있는 회사 직원. 공유·해제는 활동 기록에 남아요.
    if (pathname === '/api/asset-shares' || pathname.startsWith('/api/asset-shares/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const isAdvertiser = Boolean(requester.isAdvertiserAccount);
      if (!isAdvertiser && !(hasPermission(requester, 'advertisers.view') || hasPermission(requester, 'advertisers.manage'))) {
        return sendJson(res, 403, { error: '공유 자료를 볼 권한이 없습니다.' });
      }
      await ensureAssetLibraryTables();
      const tenantId = await getCurrentTenantId();
      const canManage = !isAdvertiser && isCompanyStaff(requester) && hasPermission(requester, 'advertisers.manage');
      const SHARE_SELECT = `SELECT s.*, i.data AS asset_data, f.name AS file_name, f.size AS file_size
        FROM asset_shares s LEFT JOIN asset_items i ON i.tenant_id = s.tenant_id AND i.asset_id = s.asset_id
        LEFT JOIN asset_files f ON f.tenant_id = s.tenant_id AND f.asset_id = s.asset_id`;
      if (req.method === 'GET' && pathname === '/api/asset-shares') {
        const q = new URL(req.url, 'http://x').searchParams;
        const advertiserId = cleanText(q.get('advertiserId') || '', 120);
        if (!advertiserId) return sendJson(res, 400, { error: 'advertiserId가 필요합니다.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const r = await pgPool.query(`${SHARE_SELECT} WHERE s.tenant_id = $1 AND s.advertiser_id::text = $2 ORDER BY s.created_at DESC`, [tenantId, advertiserId]);
        // 광고주 계정에는 지워졌거나 휴지통에 있는 자료는 빼고 보여줘요.
        const items = r.rows.map(shareRowToJson).filter(x => !isAdvertiser || !x.missing);
        return sendJson(res, 200, { items, canManage, isAdvertiser });
      }
      const shareFile = pathname.match(/^\/api\/asset-shares\/([0-9a-fA-F-]{36})\/file$/);
      if (req.method === 'GET' && shareFile) {
        const r = await pgPool.query(`SELECT s.advertiser_id::text AS advertiser_id, i.data->>'deletedAt' AS deleted_at, f.name, f.mime, f.data
          FROM asset_shares s JOIN asset_items i ON i.tenant_id = s.tenant_id AND i.asset_id = s.asset_id
          JOIN asset_files f ON f.tenant_id = s.tenant_id AND f.asset_id = s.asset_id WHERE s.id = $1 AND s.tenant_id = $2`, [shareFile[1], tenantId]);
        const row = r.rows[0];
        if (!row || !canAccessAdvertiser(requester, row.advertiser_id) || (isAdvertiser && row.deleted_at)) return sendJson(res, 404, { error: '파일을 찾을 수 없어요.' });
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Disposition': contentDisposition(row.name) });
        res.end(row.data);
        return true;
      }
      if (!canManage) return sendJson(res, 403, { error: '자료를 공유하거나 해제할 권한이 없습니다.' });
      if (req.method === 'POST' && pathname === '/api/asset-shares') {
        const body = await readJson(req);
        const advertiserId = cleanText(body?.advertiserId || '', 120);
        const assetId = String(body?.assetId || '');
        if (!advertiserId || !isAssetId(assetId)) return sendJson(res, 400, { error: '광고주와 자료를 골라 주세요.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const adv = await pgPool.query('SELECT id FROM advertisers WHERE id::text = $1 AND tenant_id = $2', [advertiserId, tenantId]);
        if (!adv.rows[0]) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
        const asset = await pgPool.query('SELECT data FROM asset_items WHERE tenant_id = $1 AND asset_id = $2', [tenantId, assetId]);
        const a = asset.rows[0]?.data;
        if (!a || a.deletedAt) return sendJson(res, 404, { error: '자산 보관함에 없는 자료예요. 서버에 저장된 뒤 공유할 수 있어요.' });
        if (a.advertiserId && String(a.advertiserId) !== String(adv.rows[0].id)) return sendJson(res, 400, { error: '다른 광고주의 자료는 공유할 수 없어요.' });
        const actorName = actorNameOf(requester) || '';
        const ins = await pgPool.query(`INSERT INTO asset_shares (tenant_id, advertiser_id, asset_id, label, shared_by, shared_by_name) VALUES ($1,$2,$3,$4,$5,$6)
          ON CONFLICT (tenant_id, advertiser_id, asset_id) DO NOTHING RETURNING id`, [tenantId, adv.rows[0].id, assetId, cleanText(a.name || '', 300), userKeyOf(requester), actorName || null]);
        if (ins.rows[0]) {
          await addLog({ action: 'asset_shared', advertiserId: String(adv.rows[0].id), assetId, assetName: a.name || assetId, assetTypeLabel: ASSET_TYPE_LABEL[a.assetType] || '', actorId: requester.id, actorName });
        }
        const out = await pgPool.query(`${SHARE_SELECT} WHERE s.tenant_id = $1 AND s.advertiser_id = $2 AND s.asset_id = $3`, [tenantId, adv.rows[0].id, assetId]);
        return sendJson(res, ins.rows[0] ? 201 : 200, shareRowToJson(out.rows[0]));
      }
      const shareMatch = pathname.match(/^\/api\/asset-shares\/([0-9a-fA-F-]{36})$/);
      if (req.method === 'DELETE' && shareMatch) {
        const r = await pgPool.query(`${SHARE_SELECT} WHERE s.id = $1 AND s.tenant_id = $2`, [shareMatch[1], tenantId]);
        const row = r.rows[0];
        if (!row) return sendJson(res, 404, { error: '공유 자료를 찾을 수 없어요.' });
        if (!canAccessAdvertiser(requester, String(row.advertiser_id))) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        await pgPool.query('DELETE FROM asset_shares WHERE id = $1 AND tenant_id = $2', [row.id, tenantId]);
        const j = shareRowToJson(row);
        await addLog({ action: 'asset_unshared', advertiserId: String(row.advertiser_id), assetId: row.asset_id, assetName: j.name, assetTypeLabel: ASSET_TYPE_LABEL[j.assetType] || '', actorId: requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 404, { error: '없는 주소예요.' });
    }
    // ── 광고주 회사 담당자(연락처) - 서버 저장, 팀 전체 공유 ──────────────
    if (pathname.startsWith('/api/advertiser-contacts')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();

      if (req.method === 'GET' && pathname === '/api/advertiser-contacts') {
        const q = new URL(req.url, 'http://x').searchParams;
        const advertiserId = q.get('advertiserId');
        if (advertiserId && !canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const rows = await pgPool.query(
          `SELECT id, advertiser_id, name, title, email, phone, note, created_at, updated_at FROM advertiser_contacts
           WHERE tenant_id = $1 ${advertiserId ? 'AND advertiser_id = $2' : ''} ORDER BY created_at DESC`,
          advertiserId ? [tenantId, advertiserId] : [tenantId]
        );
        const accessible = rows.rows.filter(r => canAccessAdvertiser(requester, r.advertiser_id));
        return sendJson(res, 200, { items: accessible });
      }
      // 고치기·지우기는 광고주 관리 권한이 있는 내부 계정만(광고주 계정은 보기만) 합니다.
      if (req.method !== 'GET' && (requester.isAdvertiserAccount || !hasPermission(requester, 'advertisers.manage'))) {
        return sendJson(res, 403, { error: '광고주 담당자를 고칠 권한이 없습니다.' });
      }
      if (req.method === 'POST' && pathname === '/api/advertiser-contacts') {
        const body = await readJson(req);
        const advertiserId = cleanText(body.advertiserId || '', 120);
        const name = cleanText(body.name || '', 100);
        if (!advertiserId) return sendJson(res, 400, { error: 'advertiserId가 필요합니다.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        if (!name) return sendJson(res, 400, { error: '이름을 입력하세요.' });
        const contactError = validateContactInput({ email: cleanText(body.email || '', 200), phone: cleanText(body.phone || '', 50) });
        if (contactError) return sendJson(res, 400, { error: contactError });
        const insert = await pgPool.query(
          `INSERT INTO advertiser_contacts (tenant_id, advertiser_id, name, title, email, phone, note)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, advertiser_id, name, title, email, phone, note, created_at, updated_at`,
          [tenantId, advertiserId, name, cleanText(body.title || '', 100) || null, cleanText(body.email || '', 200) || null, cleanText(body.phone || '', 50) || null, cleanText(body.note || '', 500) || null]
        );
        await addLog({ action: 'advertiser_contact_created', advertiserId: String(advertiserId), contactName: name, actorId: requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 201, insert.rows[0]);
      }
      const contactMatch = pathname.match(/^\/api\/advertiser-contacts\/([^/]+)$/);
      if (req.method === 'PATCH' && contactMatch) {
        const contactId = contactMatch[1];
        const existing = await pgPool.query('SELECT advertiser_id FROM advertiser_contacts WHERE id=$1 AND tenant_id=$2', [contactId, tenantId]);
        if (!existing.rows[0]) return sendJson(res, 404, { error: '담당자를 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(requester, existing.rows[0].advertiser_id)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const body = await readJson(req);
        const name = cleanText(body.name || '', 100);
        if (!name) return sendJson(res, 400, { error: '이름을 입력하세요.' });
        const email = cleanText(body.email || '', 200);
        const phone = cleanText(body.phone || '', 50);
        const contactError = validateContactInput({ email, phone });
        if (contactError) return sendJson(res, 400, { error: contactError });
        const upd = await pgPool.query(
          `UPDATE advertiser_contacts SET name=$3, title=$4, email=$5, phone=$6, note=$7, updated_at=now()
           WHERE id=$1 AND tenant_id=$2 RETURNING id, advertiser_id, name, title, email, phone, note, created_at, updated_at`,
          [contactId, tenantId, name, cleanText(body.title || '', 100) || null, email || null, phone || null, cleanText(body.note || '', 500) || null]
        );
        await addLog({ action: 'advertiser_contact_updated', advertiserId: String(existing.rows[0].advertiser_id), contactName: name, actorId: requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, upd.rows[0]);
      }
      if (req.method === 'DELETE' && contactMatch) {
        const contactId = contactMatch[1];
        const existing = await pgPool.query('SELECT advertiser_id, name FROM advertiser_contacts WHERE id=$1 AND tenant_id=$2', [contactId, tenantId]);
        if (!existing.rows[0]) return sendJson(res, 404, { error: '담당자를 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(requester, existing.rows[0].advertiser_id)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        await pgPool.query('DELETE FROM advertiser_contacts WHERE id=$1 AND tenant_id=$2', [contactId, tenantId]);
        await addLog({ action: 'advertiser_contact_deleted', advertiserId: String(existing.rows[0].advertiser_id), contactName: existing.rows[0].name || '', actorId: requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, { ok: true });
      }
    }

    // ── 광고주 > 광고계정 장부: 네이버웍스 게시판 "광고관리"를 옮긴 장부(유니버스 광고주와 따로) ──
    // 전체 광고주를 맡은 회사 직원만 봅니다(수수료 정보가 있어 광고주 계정·일부 광고주 담당 팀원은 못 봐요).
    // ---- 업무 > 보고 체크: 날짜 × 광고주 일일 보고 체크표 ----
    if (pathname === '/api/report-checks' || pathname.startsWith('/api/report-checks/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canUseReportChecks(requester)) return sendJson(res, 403, { error: '보고 체크는 회사 직원만 쓸 수 있어요.' });
      await ensureReportCheckTables();
      const tenantId = await getCurrentTenantId();
      const actorName = actorNameOf(requester) || '';
      const visibleAdvertisers = async () => (await pgPool.query(
        'SELECT id::text AS id, name, daily_report_check FROM advertisers WHERE tenant_id = $1 ORDER BY name', [tenantId]
      )).rows.filter(a => canAccessAdvertiser(requester, a.id));

      if (req.method === 'GET' && pathname === '/api/report-checks') {
        const qs = new URL(req.url, 'http://x').searchParams;
        const today = kstDate();
        const month = isReportCheckMonth(qs.get('month')) ? qs.get('month') : today.slice(0, 7);
        const advertisers = await visibleAdvertisers();
        const ids = advertisers.map(a => a.id);
        const from = `${month}-01`;
        const rows = ids.length ? (await pgPool.query(
          `SELECT advertiser_id::text AS advertiser_id, to_char(report_date, 'YYYY-MM-DD') AS report_date, source, checked_by, checked_at
             FROM report_checks WHERE tenant_id = $1 AND advertiser_id = ANY($2::uuid[])
              AND report_date >= $3::date AND report_date < ($3::date + interval '1 month')`,
          [tenantId, ids, from])).rows : [];
        const memos = (await pgPool.query(
          `SELECT to_char(report_date, 'YYYY-MM-DD') AS report_date, memo FROM report_check_days
            WHERE tenant_id = $1 AND report_date >= $2::date AND report_date < ($2::date + interval '1 month')`,
          [tenantId, from])).rows;
        const view = buildReportCheckView({ month, today, advertisers, rows, memos });
        return sendJson(res, 200, { ...view, canChooseAdvertisers: canChooseReportCheckAdvertisers(requester) });
      }
      const body = await readJson(req);
      // 한 칸 체크·해제
      if (req.method === 'PUT' && pathname === '/api/report-checks/cell') {
        const advertiserId = cleanText(body?.advertiserId || '', 60);
        const date = String(body?.date || '');
        if (!/^[0-9a-f-]{36}$/i.test(advertiserId) || !isReportCheckDate(date)) return sendJson(res, 400, { error: '광고주와 날짜를 확인해 주세요.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
        if (body?.checked) await markReportChecked(pgPool, { tenantId, advertiserId, date, source: 'manual', checkedBy: actorName });
        else await unmarkReportChecked(pgPool, { tenantId, advertiserId, date });
        return sendJson(res, 200, { ok: true });
      }
      // 날짜별 비고
      if (req.method === 'PUT' && pathname === '/api/report-checks/memo') {
        const date = String(body?.date || '');
        if (!isReportCheckDate(date)) return sendJson(res, 400, { error: '날짜를 확인해 주세요.' });
        const memo = normalizeReportCheckMemo(body?.memo);
        if (!memo) await pgPool.query('DELETE FROM report_check_days WHERE tenant_id = $1 AND report_date = $2::date', [tenantId, date]);
        else await pgPool.query(
          `INSERT INTO report_check_days (tenant_id, report_date, memo, updated_by) VALUES ($1, $2::date, $3, $4)
           ON CONFLICT (tenant_id, report_date) DO UPDATE SET memo = EXCLUDED.memo, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [tenantId, date, memo, actorName || null]);
        return sendJson(res, 200, { ok: true, memo });
      }
      // 체크표에 넣을 광고주(열) 고르기
      if (req.method === 'PUT' && pathname === '/api/report-checks/advertisers') {
        if (!canChooseReportCheckAdvertisers(requester)) return sendJson(res, 403, { error: '체크표 광고주는 전체 광고주를 맡은 직원만 고를 수 있어요.' });
        const ids = Array.isArray(body?.ids) ? body.ids.map(x => String(x)).filter(x => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 1000) : [];
        await pgPool.query('UPDATE advertisers SET daily_report_check = (id = ANY($2::uuid[])) WHERE tenant_id = $1', [tenantId, ids]);
        return sendJson(res, 200, { ok: true, count: ids.length });
      }
      return sendJson(res, 404, { error: '찾을 수 없습니다.' });
    }

    // ---- 보고서 > 데일리 보고: 카톡에 붙여넣을 광고주별 보고 문구. 완료하면 보고 체크의 오늘 칸을 체크합니다 ----
    if (pathname.startsWith('/api/daily-reports/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canUseReportChecks(requester)) return sendJson(res, 403, { error: '데일리 보고는 회사 직원만 쓸 수 있어요.' });
      const qs = new URL(req.url, 'http://x').searchParams;
      const body = req.method === 'GET' ? {} : await readJson(req);
      const advertiserId = cleanText(qs.get('advertiserId') || body?.advertiserId || '', 60);
      if (!/^[0-9a-f-]{36}$/i.test(advertiserId)) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
      if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
      await ensureDailyReportTables();
      const tenantId = await getCurrentTenantId();
      const adv = (await pgPool.query('SELECT id::text AS id, name, kpi_revenue_basis FROM advertisers WHERE id=$1 AND tenant_id=$2', [advertiserId, tenantId])).rows[0];
      if (!adv) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      const actorName = actorNameOf(requester) || '';
      const today = kstDate();

      if (req.method === 'GET' && pathname === '/api/daily-reports/data') {
        const range = dailyReportRange(String(qs.get('from') || ''), String(qs.get('to') || ''), today);
        if (range.error) return sendJson(res, 400, { error: range.error });
        const basis = normalizeRevenueBasis(adv.kpi_revenue_basis);
        const [metrics, accounts, saved, message, store] = await Promise.all([
          pgQueryWithRetry(
            `SELECT channel, to_char(date,'YYYY-MM-DD') AS date, impressions::float8 AS impressions, clicks::float8 AS clicks, spend::float8 AS spend,
                    db_count::float8 AS "dbCount", purchases::float8 AS purchases, revenue::float8 AS revenue, unconfirmed_count::float8 AS unconfirmed
               FROM daily_metrics WHERE tenant_id=$1 AND advertiser_id=$2 AND date BETWEEN $3::date AND $4::date ${AD_CHANNELS_EXCLUDE_CLAUSE} ORDER BY date, channel`,
            [tenantId, advertiserId, range.readFrom, range.to]),
          pgPool.query(
            `SELECT channel, last_synced_at AS "lastSyncedAt", last_sync_error AS error FROM media_accounts
              WHERE tenant_id=$1 AND advertiser_id=$2 AND status='connected' AND channel = ANY($3::text[]) ORDER BY channel`,
            [tenantId, advertiserId, [...IMPLEMENTED_METRIC_CHANNELS]]),
          pgPool.query('SELECT settings FROM daily_report_settings WHERE advertiser_id=$1 AND tenant_id=$2', [advertiserId, tenantId]),
          pgPool.query(
            `SELECT message, to_char(data_from,'YYYY-MM-DD') AS "from", to_char(data_to,'YYYY-MM-DD') AS "to", completed_by AS "completedBy", completed_at AS "completedAt"
               FROM daily_report_messages WHERE advertiser_id=$1 AND tenant_id=$2 AND report_date=$3::date`, [advertiserId, tenantId, today]),
          basis === 'store' ? storeRevenueFor(tenantId, advertiserId, range.readFrom, range.to) : null,
        ]);
        return sendJson(res, 200, {
          advertiser: { id: adv.id, name: adv.name }, today, range, basis,
          rows: metrics.rows, store,
          channels: accounts.rows.map(a => a.channel),
          warnings: dailyReportWarnings({ accounts: accounts.rows, rows: metrics.rows, from: range.from, to: range.to }),
          settings: saved.rows[0] ? normalizeDailyReportSettings(saved.rows[0].settings) : null,
          message: message.rows[0] || null,
        });
      }
      // 직접 쓰는 서식용: 누적 기간의 날짜별 성과와, 캠페인·광고세트·소재 이름별 성과(보고 기간·누적)
      if (req.method === 'GET' && pathname === '/api/daily-reports/breakdown') {
        const range = dailyReportRange(String(qs.get('from') || ''), String(qs.get('to') || ''), today);
        if (range.error) return sendJson(res, 400, { error: range.error });
        const level = DAILY_REPORT_LEVELS.includes(qs.get('level')) ? qs.get('level') : 'adgroup';
        const cumulativeFrom = dailyReportCumulativeFrom(String(qs.get('cumulativeFrom') || ''), range);
        const table = level === 'campaign' ? 'campaign_daily_metrics' : 'creative_daily_metrics';
        const nameColumn = { campaign: 'campaign_name', adgroup: 'adgroup_name', ad: 'ad_name' }[level];
        const sums = (alias, where) => `json_build_object(${[['impressions', 'impressions'], ['clicks', 'clicks'], ['spend', 'spend'], ['dbCount', 'db_count'], ['purchases', 'purchases'], ['revenue', 'revenue']]
          .map(([key, column]) => `'${key}', COALESCE(SUM(${column}) FILTER (WHERE ${where}), 0)::float8`).join(', ')}) AS ${alias}`;
        const [daily, names, store] = await Promise.all([
          pgQueryWithRetry(
            `SELECT channel, to_char(date,'YYYY-MM-DD') AS date, impressions::float8 AS impressions, clicks::float8 AS clicks, spend::float8 AS spend,
                    db_count::float8 AS "dbCount", purchases::float8 AS purchases, revenue::float8 AS revenue, unconfirmed_count::float8 AS unconfirmed
               FROM daily_metrics WHERE tenant_id=$1 AND advertiser_id=$2 AND date BETWEEN $3::date AND $4::date ${AD_CHANNELS_EXCLUDE_CLAUSE} ORDER BY date, channel`,
            [tenantId, advertiserId, cumulativeFrom, range.to]),
          pgQueryWithRetry(
            `SELECT channel, COALESCE(${nameColumn}, '') AS name, ${sums('"current"', 'date >= $5::date')}, ${sums('cumulative', 'true')}
               FROM ${table} WHERE tenant_id=$1 AND advertiser_id=$2 AND date BETWEEN $3::date AND $4::date ${AD_CHANNELS_EXCLUDE_CLAUSE}
              GROUP BY 1, 2 HAVING SUM(spend) > 0 OR SUM(db_count) > 0 OR SUM(clicks) > 0 ORDER BY SUM(spend) DESC LIMIT 500`,
            [tenantId, advertiserId, cumulativeFrom, range.to, range.from]),
          normalizeRevenueBasis(adv.kpi_revenue_basis) === 'store' ? storeRevenueFor(tenantId, advertiserId, cumulativeFrom, range.to) : null,
        ]);
        return sendJson(res, 200, { cumulativeFrom, level, rows: daily.rows, names: names.rows, store });
      }
      if (req.method === 'PUT' && pathname === '/api/daily-reports/settings') {
        const settings = normalizeDailyReportSettings(body?.settings);
        if (!settings.useTemplate && !settings.metrics.length) return sendJson(res, 400, { error: '보고할 지표를 하나 이상 골라 주세요.' });
        if (settings.useTemplate && !settings.template.trim()) return sendJson(res, 400, { error: '서식을 적어 주세요.' });
        await pgPool.query(
          `INSERT INTO daily_report_settings (advertiser_id, tenant_id, settings, updated_by) VALUES ($1,$2,$3,$4)
           ON CONFLICT (advertiser_id) DO UPDATE SET settings=EXCLUDED.settings, updated_by=EXCLUDED.updated_by, updated_at=now()`,
          [advertiserId, tenantId, JSON.stringify(settings), actorName || null]);
        return sendJson(res, 200, { ok: true, settings });
      }
      // 보고 완료: 보낸 문구를 남기고 보고 체크의 오늘(한국 날짜) 칸을 체크합니다. 이미 체크된 칸은 그대로 둡니다.
      if (req.method === 'POST' && pathname === '/api/daily-reports/complete') {
        const range = dailyReportRange(String(body?.from || ''), String(body?.to || ''), today);
        if (range.error) return sendJson(res, 400, { error: range.error });
        const message = normalizeDailyReportText(body?.message);
        if (!message) return sendJson(res, 400, { error: '보고 문구가 비어 있어요.' });
        await pgPool.query(
          `INSERT INTO daily_report_messages (tenant_id, advertiser_id, report_date, data_from, data_to, message, completed_by)
           VALUES ($1,$2,$3::date,$4::date,$5::date,$6,$7)
           ON CONFLICT (advertiser_id, report_date) DO UPDATE SET data_from=EXCLUDED.data_from, data_to=EXCLUDED.data_to,
             message=EXCLUDED.message, completed_by=EXCLUDED.completed_by, completed_at=now()`,
          [tenantId, advertiserId, today, range.from, range.to, message, actorName || null]);
        await markReportChecked(pgPool, { tenantId, advertiserId, date: today, source: 'kakao', checkedBy: actorName, includeAdvertiser: true });
        return sendJson(res, 200, { ok: true, date: today });
      }
      // 완료 취소: 오늘 칸의 체크를 풉니다(잘못 눌렀을 때). 보낸 문구 기록도 지웁니다.
      if (req.method === 'POST' && pathname === '/api/daily-reports/cancel') {
        await pgPool.query('DELETE FROM daily_report_messages WHERE advertiser_id=$1 AND tenant_id=$2 AND report_date=$3::date', [advertiserId, tenantId, today]);
        await unmarkReportChecked(pgPool, { tenantId, advertiserId, date: today });
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 404, { error: '찾을 수 없습니다.' });
    }

    if (pathname === '/api/ad-ledger' || pathname.startsWith('/api/ad-ledger/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canViewLedger(requester, hasPermission)) return sendJson(res, 403, { error: '광고계정 장부는 전체 광고주를 맡은 회사 직원만 볼 수 있어요.' });
      const canEdit = canEditLedger(requester, hasPermission);
      // 영업 경로 수수료율·지급 방식·계정 예외 율은 정산 정보라 정산 담당만 보고 고칩니다.
      const canSettle = canViewSettlement(requester, hasPermission);
      const tenantId = await getCurrentTenantId();
      const actor = { actorId: requester.id, actorName: actorNameOf(requester) };
      const ENTRY_SELECT = `SELECT e.*, p.name AS partner_name, p.kind AS partner_kind, a.name AS linked_advertiser_name
          FROM ad_ledger_entries e
          LEFT JOIN ad_ledger_partners p ON p.id = e.partner_id
          LEFT JOIN advertisers a ON a.id = e.advertiser_id`;
      const loadEntry = async id => {
        if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
        const r = await pgPool.query(`${ENTRY_SELECT} WHERE e.id = $1 AND e.tenant_id = $2`, [id, tenantId]);
        return r.rows[0] ? entryFromRow(r.rows[0]) : null;
      };
      const loadPartners = async () => {
        const r = await pgPool.query(
          `SELECT p.id, p.name, p.kind, p.note, p.rates, p.pay_mode, to_char(p.ended_on, 'YYYY-MM-DD') AS ended_on,
                  (SELECT count(*)::int FROM ad_ledger_entries e WHERE e.partner_id = p.id) AS entry_count,
                  (SELECT count(*)::int FROM ad_ledger_entries e WHERE e.partner_id = p.id AND e.status = 'active') AS active_count
             FROM ad_ledger_partners p WHERE p.tenant_id = $1 ORDER BY p.name`, [tenantId]);
        return r.rows.map(p => ({ id: String(p.id), name: p.name, kind: p.kind, note: p.note || '', entryCount: p.entry_count, activeCount: p.active_count, endedOn: p.ended_on || '', ...(canSettle ? { rates: p.rates || {}, payMode: p.pay_mode || '' } : {}) }));
      };
      // 저장 전 확인: 연결할 유니버스 광고주·영업 경로가 이 회사 것인지
      const checkRefs = async value => {
        if (value.advertiserId) {
          const a = await pgPool.query('SELECT 1 FROM advertisers WHERE id = $1 AND tenant_id = $2', [value.advertiserId, tenantId]);
          if (!a.rows[0]) return '연결할 유니버스 광고주를 찾을 수 없어요.';
        }
        if (value.partnerId) {
          const p = await pgPool.query('SELECT 1 FROM ad_ledger_partners WHERE id = $1 AND tenant_id = $2', [value.partnerId, tenantId]);
          if (!p.rows[0]) return '영업 경로를 찾을 수 없어요.';
        }
        return '';
      };
      const duplicateMessage = '같은 매체에 같은 계정 아이디가 이미 장부에 있어요.';
      const logLink = async (before, after, entry) => {
        if ((before || '') === (after || '')) return;
        if (before) await addLog({ action: 'ad_ledger_unlinked', advertiserId: String(before), media: entry.media, advertiserName: entry.advertiserName, accountNo: entry.accountNo, ...actor });
        if (after) await addLog({ action: 'ad_ledger_linked', advertiserId: String(after), media: entry.media, advertiserName: entry.advertiserName, accountNo: entry.accountNo, ...actor });
      };

      if (req.method === 'GET' && pathname === '/api/ad-ledger') {
        const r = await pgPool.query(`${ENTRY_SELECT} WHERE e.tenant_id = $1 ORDER BY e.registered_on DESC NULLS LAST, e.created_at DESC`, [tenantId]);
        const adv = await pgPool.query('SELECT id, name FROM advertisers WHERE tenant_id = $1 ORDER BY name', [tenantId]);
        const partnersAll = await loadPartners();
        const partnerById = new Map(partnersAll.map(p => [p.id, p]));
        // 정산 담당에게는 계정마다 실제로 쓰이는 영업 경로 율(카드 율 또는 계정 예외)을 같이 보여 줘요.
        const routeRateOf = e => {
          const p = e.partnerId ? partnerById.get(e.partnerId) : null;
          if (!p || !(p.kind === 'agency' || p.kind === 'freelancer')) return '';
          if (e.partnerRate !== '') return e.partnerRate;
          const fee = (e.commissionMode && e.commissionMode !== 'none') || e.bonusRecipient;
          const t = (p.rates || {})[mediaKeyOf(e.media)] || {};
          const v = fee ? (t.feeRate ?? t.rate) : t.rate;
          return v === undefined || v === null || v === '' ? '' : String(v);
        };
        return sendJsonCompressed(req, res, 200, {
          items: r.rows.map(entryFromRow).map(e => {
            const p = e.partnerId ? partnerById.get(e.partnerId) : null;
            const routePays = Boolean(p && (p.kind === 'agency' || p.kind === 'freelancer'));
            // 영업 경로(재대행사·프리랜서)에 주는 수수료: 율·지급 방식은 정산 담당만, 다른 팀원은 "영업 경로 지급"만
            const routePayMode = routePays ? (canSettle ? (p.payMode || (p.kind === 'freelancer' ? 'personal' : 'business')) : 'hidden') : '';
            return canSettle ? { ...e, routeRate: routeRateOf(e), routePayMode } : { ...e, partnerRate: '', routePayMode };
          }),
          partners: partnersAll,
          canSettle,
          advertisers: adv.rows.map(a => ({ id: String(a.id), name: a.name })),
          canEdit,
        });
      }
      if (req.method === 'GET' && pathname === '/api/ad-ledger/history') {
        const q = new URL(req.url, 'http://x').searchParams;
        const r = await pgPool.query(
          `SELECT id, action, data, created_at AS "createdAt" FROM activity_logs
            WHERE tenant_id = $1 AND action = ANY($2::text[])
              AND ($3::bigint IS NULL OR id < $3::bigint)
            ORDER BY id DESC LIMIT $4`,
          [tenantId, canSettle ? LEDGER_HISTORY_ACTIONS : LEDGER_HISTORY_ACTIONS.filter(a => !SETTLEMENT_HISTORY_ACTIONS.includes(a)), parseBeforeId(q.get('before')), LEDGER_HISTORY_PAGE_SIZE + 1]);
        const items = r.rows.slice(0, LEDGER_HISTORY_PAGE_SIZE).map(describeLedgerHistory);
        return sendJson(res, 200, { items, nextBefore: r.rows.length > LEDGER_HISTORY_PAGE_SIZE ? items[items.length - 1].id : null });
      }
      // ---- 장부 요청(신규·이관, 내용 변경, 수수료지급, 광고비 입출금) ----
      if (pathname === '/api/ad-ledger/requests' || pathname.startsWith('/api/ad-ledger/requests/')) {
        const REQ_SELECT = `SELECT r.id, r.kind, r.status, r.entry_id, r.payload, r.title, r.memo, r.amount, r.requested_by, r.requested_on,
              r.handled_by, r.handled_at, r.reject_reason, r.source,
              CASE WHEN e.id IS NULL THEN '' ELSE concat_ws(' · ', e.media, e.advertiser_name, NULLIF(e.account_no, '')) END AS entry_label`;
        const REQ_FROM = 'FROM ad_ledger_requests r LEFT JOIN ad_ledger_entries e ON e.id = r.entry_id';
        const loadRequest = async (id, withText = false) => {
          if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
          const r = await pgPool.query(`${REQ_SELECT}${withText ? ', r.original_text' : ''} ${REQ_FROM} WHERE r.id = $1 AND r.tenant_id = $2`, [id, tenantId]);
          return r.rows[0] ? requestFromRow(r.rows[0], withText) : null;
        };
        if (req.method === 'GET' && pathname === '/api/ad-ledger/requests/pending-count') {
          const r = await pgPool.query(`SELECT count(*)::int AS n FROM ad_ledger_requests WHERE tenant_id = $1 AND status = 'pending'`, [tenantId]);
          return sendJson(res, 200, { pending: r.rows[0]?.n || 0 });
        }
        if (req.method === 'GET' && pathname === '/api/ad-ledger/requests') {
          const r = await pgPool.query(`${REQ_SELECT} ${REQ_FROM} WHERE r.tenant_id = $1 ORDER BY r.requested_on DESC NULLS LAST, r.created_at DESC`, [tenantId]);
          return sendJsonCompressed(req, res, 200, { items: r.rows.map(x => requestFromRow(x)), canEdit });
        }
        const one = pathname.match(/^\/api\/ad-ledger\/requests\/([0-9a-f-]{36})(?:\/(complete|reject|complete-plan))?$/i);
        if (req.method === 'GET' && one && !one[2]) {
          const item = await loadRequest(one[1], true);
          return item ? sendJson(res, 200, item) : sendJson(res, 404, { error: '요청을 찾을 수 없어요.' });
        }
        if (req.method === 'POST' && pathname === '/api/ad-ledger/requests/export') {
          const body = await readJson(req);
          const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(id => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 20000) : [];
          const r = ids.length ? await pgPool.query(`${REQ_SELECT} ${REQ_FROM} WHERE r.tenant_id = $1 AND r.id = ANY($2::uuid[]) ORDER BY r.requested_on DESC NULLS LAST, r.created_at DESC`, [tenantId, ids]) : { rows: [] };
          const table = requestExportTable(r.rows.map(x => requestFromRow(x)));
          const sheet = XLSX.utils.aoa_to_sheet(table);
          sheet['!cols'] = table[0].map((h, i) => ({ wch: [12, 6, 10, 40, 12, 22, 18, 14][i] || 12 }));
          const book = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(book, sheet, '장부 요청');
          const out = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
          const fileName = `장부요청_${kstToday()}.xlsx`;
          res.writeHead(200, {
            ...SECURITY_HEADERS, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="ad-ledger-requests.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          });
          res.end(out);
          return;
        }
        if (!canEdit) return sendJson(res, 403, { error: '장부 요청을 쓰거나 처리할 권한이 없어요(광고주 관리 권한 필요).' });

        // 게시판 백업 → 요청(옛 글은 모두 처리 완료, 장부는 건드리지 않음). 같은 글 번호는 다시 넣지 않아요.
        if (req.method === 'POST' && (pathname === '/api/ad-ledger/requests/import/preview' || pathname === '/api/ad-ledger/requests/import')) {
          const body = await readJson(req);
          const posts = Array.isArray(body.posts) ? body.posts.slice(0, REQUEST_IMPORT_MAX) : [];
          const reqs = boardPostsToRequests(posts);
          const existing = await pgPool.query('SELECT source_post_id FROM ad_ledger_requests WHERE tenant_id = $1 AND source_post_id IS NOT NULL', [tenantId]);
          const have = new Set(existing.rows.map(x => x.source_post_id));
          const fresh = reqs.filter(r => !have.has(r.postId));
          const byKind = Object.fromEntries(REQUEST_KINDS.map(k => [k, fresh.filter(r => r.kind === k).length]));
          if (pathname.endsWith('/preview')) {
            const samples = REQUEST_KINDS.flatMap(k => fresh.filter(r => r.kind === k).slice(0, 5)).map(r => ({
              kind: r.kind, title: r.title, requestedOn: r.requestedOn,
              summary: r.kind === 'funds' ? [r.payload.media, r.payload.advertiserName, r.payload.amountText].filter(Boolean).join(' · ')
                : r.kind === 'new' ? [r.payload.media, r.payload.advertiserName, r.payload.accountNo].filter(Boolean).join(' · ')
                  : r.kind === 'commission' ? [r.payload.recipient, r.payload.media, r.payload.rate !== '' ? `${r.payload.rate}%` : ''].filter(Boolean).join(' · ')
                    : r.kind === 'tax' ? [r.payload.advertiserName, r.payload.media, r.payload.month, r.payload.amountText].filter(Boolean).join(' · ')
                    : r.payload.afterText || '',
            }));
            return sendJson(res, 200, { total: reqs.length, already: reqs.length - fresh.length, byKind, samples });
          }
          let saved = 0;
          const client = await pgPool.connect();
          try {
            await client.query('BEGIN');
            for (const r of fresh) {
              const ins = await client.query(
                `INSERT INTO ad_ledger_requests (tenant_id, kind, status, payload, title, amount, requested_by, requested_on, handled_by, handled_at,
                   source, source_post_id, original_text, created_by)
                 VALUES ($1,$2,'done',$3,$4,$5,$6,$7,$8,$7::date,'import',$9,$10,$11)
                 ON CONFLICT DO NOTHING RETURNING id`,
                [tenantId, r.kind, JSON.stringify(r.payload), r.title, r.amount, r.requestedBy || null, r.requestedOn || null, '네이버웍스 게시판',
                  r.postId, r.originalText || null, actor.actorName]);
              if (ins.rows[0]) saved += 1;
            }
            await client.query('COMMIT');
          } catch (error) {
            await client.query('ROLLBACK').catch(() => {});
            throw error;
          } finally {
            client.release();
          }
          await addLog({ action: 'ad_ledger_request_imported', count: saved, skipped: reqs.length - saved, ...actor });
          return sendJson(res, 200, { saved, already: reqs.length - saved });
        }

        // 네이버웍스 알림 상태·시험(설정값 이름만 보여 줘요)
        if (pathname === '/api/ad-ledger/requests/naverworks') {
          const cfg = naverWorksConfig();
          if (req.method === 'GET') return sendJson(res, 200, { ready: cfg.ready, missing: cfg.missing });
          if (req.method === 'POST') {
            try {
              const r = await sendNaverWorksText(`[유니버스] 네이버웍스 알림 시험이에요. 보낸 사람: ${actor.actorName || ''}`);
              return sendJson(res, 200, r.skipped ? { ok: false, missing: r.missing } : { ok: true });
            } catch (err) { return sendJson(res, 502, { error: err.message }); }
          }
        }
        if (req.method === 'POST' && pathname === '/api/ad-ledger/requests') {
          const { value, error } = normalizeRequestInput(await readJson(req));
          if (error) return sendJson(res, 400, { error });
          if (value.entryId && !(await loadEntry(value.entryId))) return sendJson(res, 400, { error: '장부 계정을 찾을 수 없어요.' });
          const ins = await pgPool.query(
            `INSERT INTO ad_ledger_requests (tenant_id, kind, entry_id, payload, title, memo, amount, requested_by, requested_on, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,(now() AT TIME ZONE 'Asia/Seoul')::date,$8) RETURNING id`,
            [tenantId, value.kind, value.entryId, JSON.stringify(value.payload), value.title, value.memo, value.amount, actor.actorName]);
          const item = await loadRequest(String(ins.rows[0].id));
          await addLog({ action: 'ad_ledger_request_created', requestId: item.id, kind: item.kind, title: item.title, ...actor });
          // 네이버웍스 메시지 봇 알림(설정값이 없으면 아무것도 안 해요). 실패해도 요청은 저장돼요.
          sendNaverWorksText(requestAlertText(item, actor.actorName, process.env.APP_PUBLIC_URL))
            .then(r => { if (r.sent) console.log('[네이버웍스] 업무요청 알림 보냄'); })
            .catch(err => console.warn('[네이버웍스] 업무요청 알림 실패:', err.message));
          return sendJson(res, 201, item);
        }
        if (!one) return sendJson(res, 404, { error: '없는 요청입니다.' });
        const current = await loadRequest(one[1]);
        if (!current) return sendJson(res, 404, { error: '요청을 찾을 수 없어요.' });

        if (req.method === 'PATCH' && !one[2]) {
          if (current.status !== 'pending') return sendJson(res, 409, { error: '처리된 요청은 고칠 수 없어요.' });
          const { value, error } = normalizeRequestInput(await readJson(req));
          if (error) return sendJson(res, 400, { error });
          if (value.entryId && !(await loadEntry(value.entryId))) return sendJson(res, 400, { error: '장부 계정을 찾을 수 없어요.' });
          await pgPool.query(
            `UPDATE ad_ledger_requests SET kind=$3, entry_id=$4, payload=$5, title=$6, memo=$7, amount=$8, updated_at=now() WHERE id=$1 AND tenant_id=$2`,
            [current.id, tenantId, value.kind, value.entryId, JSON.stringify(value.payload), value.title, value.memo, value.amount]);
          return sendJson(res, 200, await loadRequest(current.id));
        }
        if (req.method === 'DELETE' && !one[2]) {
          if (current.status === 'done') return sendJson(res, 409, { error: '처리 완료한 요청은 지울 수 없어요. 기록으로 남아요.' });
          await pgPool.query('DELETE FROM ad_ledger_requests WHERE id = $1 AND tenant_id = $2', [current.id, tenantId]);
          await addLog({ action: 'ad_ledger_request_deleted', requestId: current.id, kind: current.kind, title: current.title, ...actor });
          return sendJson(res, 200, { ok: true });
        }
        if (req.method === 'POST' && one[2] === 'reject') {
          if (current.status !== 'pending') return sendJson(res, 409, { error: '이미 처리된 요청이에요.' });
          const reason = String((await readJson(req)).reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
          await pgPool.query(
            `UPDATE ad_ledger_requests SET status='rejected', reject_reason=$3, handled_by=$4, handled_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2`,
            [current.id, tenantId, reason || null, actor.actorName]);
          await addLog({ action: 'ad_ledger_request_rejected', requestId: current.id, kind: current.kind, title: current.title, reason, ...actor });
          return sendJson(res, 200, await loadRequest(current.id));
        }
        if (req.method === 'GET' && one[2] === 'complete-plan') {
          const entry = current.entryId ? await loadEntry(current.entryId) : null;
          const rp = planRequestRates(current, entry, await loadPartners());
          return sendJson(res, 200, { card: canSettle ? rp.card : null, newPartner: rp.newPartner, canSettle });
        }
        if (req.method === 'POST' && one[2] === 'complete') {
          if (current.status !== 'pending') return sendJson(res, 409, { error: '이미 처리된 요청이에요.' });
          const body = await readJson(req).catch(() => ({}));
          const entry = current.entryId ? await loadEntry(current.entryId) : null;
          const partnersNow = await loadPartners();
          const plan = planRequestApply(current, entry, partnersNow);
          if (plan.error) return sendJson(res, 400, { error: plan.error });
          const ratePlan = planRequestRates(current, entry, partnersNow);
          // 수수료지급 받는 사람이 재대행사·프리랜서 카드면: 그 사람을 영업 경로로 두고 카드 율로 계산(장부 수당 칸은 그대로)
          const card = canSettle && body?.cardFill && ratePlan.card && !ratePlan.card.otherRoute ? ratePlan.card : null;
          if (card && plan.update) {
            plan.update.partnerId = card.partnerId;
            plan.update.commissionMode = entry.commissionMode || 'none';
            plan.update.commissionRecipient = entry.commissionRecipient || null;
            plan.update.commissionRate = entry.commissionRate === '' || entry.commissionRate === undefined ? null : entry.commissionRate;
          }
          const setup = ratePlan.newPartner ? normalizePartnerSetup(body?.partnerSetup) : { value: null };
          if (setup.error) return sendJson(res, 400, { error: setup.error });
          const rateNotes = [];
          let applied = '장부는 그대로예요';
          let entryId = current.entryId || null;
          const client = await pgPool.connect();
          let before = entry;
          try {
            await client.query('BEGIN');
            const value = plan.create || plan.update;
            if (plan.create && plan.partnerName) {
              const p = await client.query(
                `INSERT INTO ad_ledger_partners (tenant_id, name, kind) VALUES ($1, $2, 'unknown')
                 ON CONFLICT (tenant_id, lower(name)) DO UPDATE SET name = ad_ledger_partners.name RETURNING id, kind, rates, pay_mode`, [tenantId, plan.partnerName]);
              value.partnerId = String(p.rows[0].id);
              // 처음 보는 영업 경로: 처리 완료 화면에서 고른 구분·지급 방식·율(빈 칸만)
              const st = setup.value;
              if (st && ratePlan.newPartner && (!p.rows[0].kind || p.rows[0].kind === 'unknown')) {
                const rates = { ...(p.rows[0].rates || {}) };
                const mk = ratePlan.newPartner.mediaKey;
                const cur = { ...(rates[mk] || {}) };
                if (canSettle) {
                  if (st.rate !== null && (cur.rate === undefined || cur.rate === null || cur.rate === '')) cur.rate = st.rate;
                  if (st.feeRate !== null && (cur.feeRate === undefined || cur.feeRate === null || cur.feeRate === '')) cur.feeRate = st.feeRate;
                  if (Object.keys(cur).length) rates[mk] = cur;
                }
                await client.query(
                  `UPDATE ad_ledger_partners SET kind = $3, pay_mode = COALESCE(pay_mode, $4), rates = $5::jsonb WHERE id = $1 AND tenant_id = $2`,
                  [value.partnerId, tenantId, st.kind, canSettle && st.payMode ? st.payMode : null, JSON.stringify(rates)]);
                rateNotes.push(`영업 경로 ${ratePlan.newPartner.name}을(를) ${({ agency: '재대행사', freelancer: '프리랜서', internal: '내부 영업자', unknown: '미분류' })[st.kind]}로 정했어요`);
              }
            }
            if (plan.create) {
              const ins = await client.query(
                `INSERT INTO ad_ledger_entries (tenant_id, media, advertiser_name, login_id, account_no, tax_invoice, partner_id, commission_mode,
                   commission_recipient, status, memo, registered_by, registered_on, created_by, tax_mode, business_no, commission_rate)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13::date, (now() AT TIME ZONE 'Asia/Seoul')::date),$14,$15,$16,$17) RETURNING id`,
                [tenantId, value.media, value.advertiserName, value.loginId, value.accountNo, value.taxMode === 'yes', value.partnerId, value.commissionMode,
                  value.commissionRecipient, value.status, value.memo, value.registeredBy || actor.actorName, value.registeredOn, actor.actorName, value.taxMode,
                  value.businessNo, value.commissionRate]);
              entryId = String(ins.rows[0].id);
              await client.query('UPDATE ad_ledger_entries SET bonus_recipient = $3, bonus_rate = $4 WHERE id = $1 AND tenant_id = $2', [entryId, tenantId, value.bonusRecipient, value.bonusRate]);
              applied = '장부에 새 줄을 넣었어요';
            } else if (plan.update) {
              await client.query(
                `UPDATE ad_ledger_entries SET media=$3, advertiser_name=$4, login_id=$5, account_no=$6, tax_invoice=$7, partner_id=$8, commission_mode=$9,
                   commission_recipient=$10, status=$11, memo=$12, tax_mode=$13, business_no=$14, commission_rate=$15, updated_at=now()
                 WHERE id=$1 AND tenant_id=$2`,
                [entry.id, tenantId, value.media, value.advertiserName, value.loginId, value.accountNo, value.taxMode === 'yes', value.partnerId, value.commissionMode,
                  value.commissionRecipient, value.status, value.memo, value.taxMode, value.businessNo, value.commissionRate]);
              await client.query('UPDATE ad_ledger_entries SET bonus_recipient = $3, bonus_rate = $4 WHERE id = $1 AND tenant_id = $2', [entry.id, tenantId, value.bonusRecipient, value.bonusRate]);
              applied = '장부에 반영했어요';
              if (card) {
                await client.query('UPDATE ad_ledger_entries SET partner_rate = $3 WHERE id = $1 AND tenant_id = $2', [entry.id, tenantId, card.exception ? card.rate : null]);
                const col = card.field === 'feeRate' ? '수수료 계정' : '일반 계정';
                if (card.fill || card.payMode) {
                  const pr = await client.query('SELECT rates FROM ad_ledger_partners WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [card.partnerId, tenantId]);
                  const rates = { ...(pr.rows[0]?.rates || {}) };
                  if (card.fill) rates[card.mediaKey] = { ...(rates[card.mediaKey] || {}), [card.field]: card.rate };
                  await client.query('UPDATE ad_ledger_partners SET rates = $3::jsonb, pay_mode = COALESCE(pay_mode, $4) WHERE id = $1 AND tenant_id = $2',
                    [card.partnerId, tenantId, JSON.stringify(rates), card.payMode || null]);
                }
                rateNotes.push(card.fill ? `${card.partnerName} 카드의 ${card.mediaKey} ${col} 율을 ${card.rate}%로 채웠어요`
                  : card.exception ? `${card.partnerName} 카드는 ${card.current}% 그대로 두고 이 계정만 ${card.rate}%로 했어요`
                    : `${card.partnerName} 카드의 ${card.mediaKey} ${col} 율(${card.rate}%)로 계산해요`);
              }
            }
            await client.query(
              `UPDATE ad_ledger_requests SET status='done', entry_id=$3, handled_by=$4, handled_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2`,
              [current.id, tenantId, entryId, actor.actorName]);
            await client.query('COMMIT');
          } catch (error) {
            await client.query('ROLLBACK').catch(() => {});
            throw error;
          } finally {
            client.release();
          }
          if (plan.create) {
            const created = await loadEntry(entryId);
            await addLog({ action: 'ad_ledger_created', entryId, media: created.media, advertiserName: created.advertiserName, accountNo: created.accountNo, ...actor });
          } else if (plan.update) {
            const after = await loadEntry(entry.id);
            const changes = changedFields(before, after);
            if (changes.length) await addLog({ action: 'ad_ledger_updated', entryId: entry.id, media: after.media, advertiserName: after.advertiserName, accountNo: after.accountNo, changes, ...actor });
          }
          if (rateNotes.length) applied = [applied, ...rateNotes].join('. ');
          await addLog({ action: 'ad_ledger_request_done', requestId: current.id, kind: current.kind, title: current.title, applied, ...actor });
          return sendJson(res, 200, { ...(await loadRequest(current.id)), applied });
        }
        return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
      }

      if (req.method === 'POST' && pathname === '/api/ad-ledger/export') {
        const body = await readJson(req);
        const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(id => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 20000) : [];
        const r = ids.length
          ? await pgPool.query(`${ENTRY_SELECT} WHERE e.tenant_id = $1 AND e.id = ANY($2::uuid[]) ORDER BY e.registered_on DESC NULLS LAST, e.created_at DESC`, [tenantId, ids])
          : { rows: [] };
        const table = ledgerExportTable(r.rows.map(entryFromRow));
        const sheet = XLSX.utils.aoa_to_sheet(table);
        sheet['!cols'] = table[0].map((h, i) => ({ wch: [8, 24, 22, 14][i] || 14 }));
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, '광고계정 장부');
        const out = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
        const fileName = `광고계정장부_${kstToday()}.xlsx`;
        res.writeHead(200, {
          ...SECURITY_HEADERS, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="ad-ledger.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        });
        res.end(out);
        return;
      }
      if (req.method !== 'GET' && !canEdit) return sendJson(res, 403, { error: '광고계정 장부를 고칠 권한이 없어요(광고주 관리 권한 필요).' });

      // 게시판 제목 붙여넣기: 미리보기(저장 안 함)와 가져오기(같은 글을 서버가 다시 읽어 저장)
      if (req.method === 'POST' && (pathname === '/api/ad-ledger/import/preview' || pathname === '/api/ad-ledger/import')) {
        const body = await readJson(req);
        const text = String(body.text ?? '').slice(0, 2_000_000);
        const { rows, skipped } = parseBoardPaste(text);
        const existingRows = await pgPool.query(
          `SELECT id, media, account_no, source_text, registered_on, source_post_id, source_part, source, created_at, updated_at
             FROM ad_ledger_entries WHERE tenant_id = $1 ORDER BY created_at, id`, [tenantId]);
        const existing = existingRows.rows.map(r => ({
          id: String(r.id), media: r.media, accountNo: r.account_no || '', sourceText: r.source_text || '',
          registeredOn: entryFromRow(r).registeredOn, postId: r.source_post_id || '', part: r.source_part || 0,
          source: r.source, createdAt: r.created_at, updatedAt: r.updated_at,
        }));
        const partnerRows = await pgPool.query('SELECT id, lower(name) AS n FROM ad_ledger_partners WHERE tenant_id = $1', [tenantId]);
        const partnerIds = new Map(partnerRows.rows.map(p => [p.n, String(p.id)]));
        const plan = planBoardImport(rows, existing);
        const checked = rows.map((row, i) => ({
          ...row,
          status: plan.statuses[i],
          duplicate: plan.statuses[i] === 'already',
          sameAccount: plan.sameAccount[i],
          invalid: !row.media || !row.advertiserName,
          partnerIsNew: Boolean(row.partnerName) && !partnerIds.has(row.partnerName.toLowerCase()),
        }));
        if (pathname === '/api/ad-ledger/import/preview') return sendJson(res, 200, { rows: checked, skipped });
        const toSave = checked.filter(r => r.status === 'new' && !r.invalid);
        const links = plan.links.filter(l => l.row.media && l.row.advertiserName);
        const client = await pgPool.connect();
        let saved = 0;
        let linked = 0;
        try {
          await client.query('BEGIN');
          for (const name of [...new Set([...toSave, ...links.filter(l => l.refresh).map(l => l.row)].map(r => r.partnerName).filter(Boolean))]) {
            if (partnerIds.has(name.toLowerCase())) continue;
            const p = await client.query(
              `INSERT INTO ad_ledger_partners (tenant_id, name, kind) VALUES ($1, $2, 'unknown')
               ON CONFLICT (tenant_id, lower(name)) DO UPDATE SET name = ad_ledger_partners.name RETURNING id`, [tenantId, name]);
            partnerIds.set(name.toLowerCase(), String(p.rows[0].id));
          }
          for (const r of toSave) {
            const ins = await client.query(
              `INSERT INTO ad_ledger_entries (tenant_id, media, advertiser_name, login_id, account_no, tax_invoice, partner_id, commission_mode,
                 commission_recipient, registered_by, registered_on, source, source_text, created_by, tax_mode, memo, source_post_id, source_part)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'import',$12,$13,$14,$15,$16,$17)
               RETURNING id`,
              [tenantId, r.media, r.advertiserName, r.loginId || null, r.accountNo || null, r.taxMode === 'yes',
                r.partnerName ? partnerIds.get(r.partnerName.toLowerCase()) : null, r.commissionMode,
                r.commissionMode === 'none' ? null : (r.commissionRecipient || null), r.registeredBy || null, r.registeredOn || null,
                r.sourceText, actor.actorName, r.taxMode, r.memo || null, r.postId || null, r.part || 0]);
            if (ins.rows[0]) saved += 1;
          }
          // 글 번호 없이 들어가 있던 예전 줄: 글 번호를 붙이고, 가져온 뒤 직접 고친 적 없는 줄은 지금 읽은 값으로 맞춥니다(수정 시각은 그대로).
          for (const l of links) {
            const r = l.row;
            if (l.refresh) {
              await client.query(
                `UPDATE ad_ledger_entries SET media=$3, advertiser_name=$4, login_id=$5, account_no=$6, tax_mode=$7, tax_invoice=$8, partner_id=$9,
                   commission_mode=$10, commission_recipient=$11, memo=$12, registered_by=COALESCE($13, registered_by), registered_on=COALESCE($14, registered_on),
                   source_post_id=$15, source_part=$16, source_text=$17
                 WHERE id=$1 AND tenant_id=$2`,
                [l.id, tenantId, r.media, r.advertiserName, r.loginId || null, r.accountNo || null, r.taxMode, r.taxMode === 'yes',
                  r.partnerName ? partnerIds.get(r.partnerName.toLowerCase()) : null, r.commissionMode,
                  r.commissionMode === 'none' ? null : (r.commissionRecipient || null), r.memo || null, r.registeredBy || null, r.registeredOn || null,
                  r.postId, r.part || 0, r.sourceText]);
            } else {
              await client.query('UPDATE ad_ledger_entries SET source_post_id=$3, source_part=$4, source_text=$5 WHERE id=$1 AND tenant_id=$2',
                [l.id, tenantId, r.postId, r.part || 0, r.sourceText]);
            }
            linked += 1;
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        const already = checked.filter(r => r.status === 'already').length;
        const sameAccount = checked.filter(r => r.status === 'new' && r.sameAccount && !r.invalid).length;
        await addLog({ action: 'ad_ledger_imported', count: saved, skipped: already, linked, ...actor });
        return sendJson(res, 200, { saved, linked, sameAccount, duplicates: already, invalid: checked.filter(r => r.invalid).length, unreadLines: skipped.length });
      }

      // 추가 수당 칸으로 옮기기(정산 담당): 수수료 칸의 "내부 영업자 수수료지급"을 추가 수당으로. apply가 아니면 미리보기만.
      if (req.method === 'POST' && pathname === '/api/ad-ledger/bonus-migrate') {
        if (!canSettle) return sendJson(res, 403, { error: '정산 담당만 할 수 있어요.' });
        const body = await readJson(req);
        const all = await pgPool.query(`${ENTRY_SELECT} WHERE e.tenant_id = $1`, [tenantId]);
        const partners = await pgPool.query('SELECT name, kind FROM ad_ledger_partners WHERE tenant_id = $1', [tenantId]);
        const plan = planBonusMigration(all.rows.map(entryFromRow), partners.rows);
        if (!body?.apply) return sendJson(res, 200, { count: plan.length, items: plan.slice(0, 200) });
        const client = await pgPool.connect();
        try {
          await client.query('BEGIN');
          for (const x of plan) {
            await client.query(
              `UPDATE ad_ledger_entries SET bonus_recipient = $3, bonus_rate = $4, commission_mode = 'none', commission_recipient = NULL, commission_rate = NULL, updated_at = now()
                WHERE id = $1 AND tenant_id = $2 AND bonus_recipient IS NULL`, [x.id, tenantId, x.recipient, x.rate]);
          }
          await client.query('COMMIT');
        } catch (err) { await client.query('ROLLBACK').catch(() => {}); throw err; } finally { client.release(); }
        await addLog({ action: 'ad_ledger_bonus_migrated', count: plan.length, ...actor });
        return sendJson(res, 200, { moved: plan.length });
      }

      // 장부 정리: 가져온 줄을 지금 읽는 방식으로 다시 읽고 매체 이름을 맞춥니다. 줄을 합치거나 지우지 않아요. apply가 아니면 미리보기만.
      if (req.method === 'POST' && pathname === '/api/ad-ledger/cleanup') {
        const body = await readJson(req);
        const all = await pgPool.query(`${ENTRY_SELECT} WHERE e.tenant_id = $1`, [tenantId]);
        const rows = all.rows.map(r => ({ ...entryFromRow(r), sourceText: r.source_text || '' }));
        const plan = planLedgerCleanup(rows);
        const partnerRows = await pgPool.query('SELECT id, lower(name) AS n FROM ad_ledger_partners WHERE tenant_id = $1', [tenantId]);
        const partnerIds = new Map(partnerRows.rows.map(p => [p.n, String(p.id)]));
        const summary = {
          total: rows.length,
          updated: plan.updates.length,
          merged: plan.deletes.length,
          editedSkipped: plan.editedSkipped,
          newPartners: plan.partnerNames.filter(n => !partnerIds.has(n.toLowerCase())),
          samples: plan.updates.slice(0, 40).map(u => ({
            label: [u.before.media, u.before.advertiserName, u.before.accountNo].filter(Boolean).join(' · '),
            changes: u.changes.map(f => ({ field: f, before: String(u.before[f] ?? ''), after: String(u.after[f] ?? '') })),
          })),
          mergedSamples: plan.deletes.slice(0, 20).map(d => d.label),
        };
        if (!body.apply) return sendJson(res, 200, summary);
        const client = await pgPool.connect();
        let partnersRemoved = 0;
        try {
          await client.query('BEGIN');
          for (const name of plan.partnerNames) {
            if (partnerIds.has(name.toLowerCase())) continue;
            const p = await client.query(
              `INSERT INTO ad_ledger_partners (tenant_id, name, kind) VALUES ($1, $2, 'unknown')
               ON CONFLICT (tenant_id, lower(name)) DO UPDATE SET name = ad_ledger_partners.name RETURNING id`, [tenantId, name]);
            partnerIds.set(name.toLowerCase(), String(p.rows[0].id));
          }
          for (const u of plan.updates) {
            const a = u.after;
            await client.query(
              `UPDATE ad_ledger_entries SET media=$3, advertiser_name=$4, login_id=$5, account_no=$6, tax_mode=$7, tax_invoice=$8, partner_id=$9,
                 commission_mode=$10, commission_recipient=$11, memo=$12, advertiser_id=$13, registered_on=$14, registered_by=$15
               WHERE id=$1 AND tenant_id=$2`,
              [u.id, tenantId, a.media, a.advertiserName, a.loginId || null, a.accountNo || null, a.taxMode, a.taxMode === 'yes',
                a.partnerName ? partnerIds.get(a.partnerName.toLowerCase()) : null, a.commissionMode, a.commissionMode === 'none' ? null : (a.commissionRecipient || null),
                a.memo || null, a.advertiserId || null, a.registeredOn || null, a.registeredBy || null]);
          }
          // 게시판에서 가져올 때 생긴 미분류 영업 경로 중 이제 아무 줄도 쓰지 않는 것은 지웁니다.
          const removed = await client.query(
            `DELETE FROM ad_ledger_partners p WHERE p.tenant_id = $1 AND p.kind = 'unknown' AND p.note IS NULL
               AND NOT EXISTS (SELECT 1 FROM ad_ledger_entries e WHERE e.partner_id = p.id) RETURNING id`, [tenantId]);
          partnersRemoved = removed.rowCount;
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        await addLog({ action: 'ad_ledger_cleaned', updated: plan.updates.length, merged: plan.deletes.length, partnersRemoved, ...actor });
        return sendJson(res, 200, { ...summary, applied: true, partnersRemoved });
      }

      if (req.method === 'POST' && pathname === '/api/ad-ledger') {
        const body = await readJson(req);
        const { value, error } = normalizeEntryInput(body);
        if (error) return sendJson(res, 400, { error });
        if (!canSettle) value.partnerRate = null;
        const refError = await checkRefs(value);
        if (refError) return sendJson(res, 400, { error: refError });
        let id;
        try {
          const ins = await pgPool.query(
            `INSERT INTO ad_ledger_entries (tenant_id, media, advertiser_name, login_id, account_no, tax_invoice, partner_id, commission_mode,
               commission_recipient, status, memo, registered_by, registered_on, advertiser_id, created_by, tax_mode, business_no, commission_rate, partner_rate)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13::date, (now() AT TIME ZONE 'Asia/Seoul')::date),$14,$15,$16,$17,$18,$19) RETURNING id`,
            [tenantId, value.media, value.advertiserName, value.loginId, value.accountNo, value.taxMode === 'yes', value.partnerId, value.commissionMode,
              value.commissionRecipient, value.status, value.memo, value.registeredBy || actor.actorName, value.registeredOn, value.advertiserId, actor.actorName, value.taxMode,
              value.businessNo, value.commissionRate, value.partnerRate]);
          id = String(ins.rows[0].id);
          await pgPool.query('UPDATE ad_ledger_entries SET bonus_recipient = $3, bonus_rate = $4 WHERE id = $1 AND tenant_id = $2', [id, tenantId, value.bonusRecipient, value.bonusRate]);
        } catch (err) {
          if (err?.code === '23505') return sendJson(res, 409, { error: duplicateMessage });
          throw err;
        }
        const entry = await loadEntry(id);
        await addLog({ action: 'ad_ledger_created', entryId: id, media: entry.media, advertiserName: entry.advertiserName, accountNo: entry.accountNo, ...actor });
        await logLink('', entry.advertiserId, entry);
        return sendJson(res, 201, entry);
      }

      const partnerMatch = pathname.match(/^\/api\/ad-ledger\/partners(?:\/([^/]+))?(?:\/(end))?$/);
      if (partnerMatch) {
        const partnerId = partnerMatch[1] || '';
        if (partnerId && !/^[0-9a-f-]{36}$/i.test(partnerId)) return sendJson(res, 404, { error: '영업 경로를 찾을 수 없어요.' });
        // 거래 종료·다시 시작: 기록과 정산 계산은 그대로, 목록에서만 기본으로 숨겨요.
        if (req.method === 'POST' && partnerId && partnerMatch[2] === 'end') {
          const ended = Boolean((await readJson(req))?.ended);
          const r = await pgPool.query(
            `UPDATE ad_ledger_partners SET ended_on = CASE WHEN $3 THEN COALESCE(ended_on, (now() AT TIME ZONE 'Asia/Seoul')::date) ELSE NULL END, updated_at = now()
              WHERE id = $1 AND tenant_id = $2 RETURNING name`, [partnerId, tenantId, ended]);
          if (!r.rows[0]) return sendJson(res, 404, { error: '영업 경로를 찾을 수 없어요.' });
          await addLog({ action: ended ? 'ad_ledger_partner_ended' : 'ad_ledger_partner_reopened', partnerName: r.rows[0].name, ...actor });
          return sendJson(res, 200, { ok: true, partners: await loadPartners() });
        }
        if (req.method === 'DELETE' && partnerId) {
          // 계정에 한 번이라도 쓰인 이름은 지우면 장부·정산에서 누구였는지 사라져서, 거래 종료를 쓰게 해요.
          const used = await pgPool.query('SELECT count(*)::int AS n FROM ad_ledger_entries WHERE partner_id = $1 AND tenant_id = $2', [partnerId, tenantId]);
          if (used.rows[0].n > 0) return sendJson(res, 409, { error: `장부 계정 ${used.rows[0].n}개에 쓰인 영업 경로라 지울 수 없어요. "거래 종료"로 숨겨 주세요.` });
          const del = await pgPool.query('DELETE FROM ad_ledger_partners WHERE id = $1 AND tenant_id = $2 RETURNING name', [partnerId, tenantId]);
          if (!del.rows[0]) return sendJson(res, 404, { error: '영업 경로를 찾을 수 없어요.' });
          await addLog({ action: 'ad_ledger_partner_deleted', partnerName: del.rows[0].name, ...actor });
          return sendJson(res, 200, { ok: true, partners: await loadPartners() });
        }
        if ((req.method === 'POST' && !partnerId) || (req.method === 'PATCH' && partnerId)) {
          const { value, error } = normalizePartnerInput(await readJson(req));
          if (error) return sendJson(res, 400, { error });
          try {
            const r = partnerId
              ? await pgPool.query('UPDATE ad_ledger_partners SET name=$3, kind=$4, note=$5, updated_at=now() WHERE id=$1 AND tenant_id=$2 RETURNING id', [partnerId, tenantId, value.name, value.kind, value.note])
              : await pgPool.query('INSERT INTO ad_ledger_partners (tenant_id, name, kind, note) VALUES ($1,$2,$3,$4) RETURNING id', [tenantId, value.name, value.kind, value.note]);
            if (!r.rows[0]) return sendJson(res, 404, { error: '영업 경로를 찾을 수 없어요.' });
          } catch (err) {
            if (err?.code === '23505') return sendJson(res, 409, { error: '같은 이름의 영업 경로가 이미 있어요.' });
            throw err;
          }
          await addLog({ action: 'ad_ledger_partner_saved', partnerName: value.name, kind: value.kind, ...actor });
          return sendJson(res, 200, { ok: true, partners: await loadPartners() });
        }
        return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
      }

      const entryMatch = pathname.match(/^\/api\/ad-ledger\/([^/]+)$/);
      if (entryMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const before = await loadEntry(entryMatch[1]);
        if (!before) return sendJson(res, 404, { error: '장부에서 찾을 수 없어요.' });
        if (req.method === 'DELETE') {
          await pgPool.query('DELETE FROM ad_ledger_entries WHERE id = $1 AND tenant_id = $2', [before.id, tenantId]);
          await addLog({ action: 'ad_ledger_deleted', entryId: before.id, media: before.media, advertiserName: before.advertiserName, accountNo: before.accountNo, ...actor });
          await logLink(before.advertiserId, '', before);
          return sendJson(res, 200, { ok: true });
        }
        const { value, error } = normalizeEntryInput(await readJson(req));
        if (error) return sendJson(res, 400, { error });
        // 정산 담당이 아니면 영업 경로 예외 율은 보지도 고치지도 않으니 저장된 값을 그대로 둡니다.
        if (!canSettle) value.partnerRate = before.partnerRate === '' || before.partnerRate === null || before.partnerRate === undefined ? null : Number(before.partnerRate);
        const refError = await checkRefs(value);
        if (refError) return sendJson(res, 400, { error: refError });
        try {
          await pgPool.query(
            `UPDATE ad_ledger_entries SET media=$3, advertiser_name=$4, login_id=$5, account_no=$6, tax_invoice=$7, partner_id=$8, commission_mode=$9,
               commission_recipient=$10, status=$11, memo=$12, registered_by=$13, registered_on=COALESCE($14::date, registered_on), advertiser_id=$15, tax_mode=$16,
               business_no=$17, commission_rate=$18, partner_rate=$19, updated_at=now()
             WHERE id=$1 AND tenant_id=$2`,
            [before.id, tenantId, value.media, value.advertiserName, value.loginId, value.accountNo, value.taxMode === 'yes', value.partnerId, value.commissionMode,
              value.commissionRecipient, value.status, value.memo, value.registeredBy, value.registeredOn, value.advertiserId, value.taxMode,
              value.businessNo, value.commissionRate, value.partnerRate]);
          await pgPool.query('UPDATE ad_ledger_entries SET bonus_recipient = $3, bonus_rate = $4 WHERE id = $1 AND tenant_id = $2', [before.id, tenantId, value.bonusRecipient, value.bonusRate]);
        } catch (err) {
          if (err?.code === '23505') return sendJson(res, 409, { error: duplicateMessage });
          throw err;
        }
        const entry = await loadEntry(before.id);
        const changes = changedFields(before, entry);
        if (changes.length) await addLog({ action: 'ad_ledger_updated', entryId: before.id, media: entry.media, advertiserName: entry.advertiserName, accountNo: entry.accountNo, changes, ...actor });
        await logLink(before.advertiserId, entry.advertiserId, entry);
        return sendJson(res, 200, entry);
      }
      return sendJson(res, 404, { error: '없는 요청입니다.' });
    }

    // ---- 업무 > 정산(월 정산: 프로텔컴 파일 → 매출보고·수수료정산·영업수당·세금계산서 발행 목록) ----
    // ── 웹 푸시 알림 구독 ──
    if (pathname.startsWith('/api/push/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      // 회사 직원과 광고주 포털 계정(승인 요청 알림)이 알림을 켤 수 있어요.
      if (!isCompanyStaff(requester) && !requester.isAdvertiserAccount) return sendJson(res, 403, { error: '이 계정은 알림을 받을 수 없어요.' });
      const tenantId = await getCurrentTenantId();
      const me = userKeyOf(requester);
      if (req.method === 'GET' && pathname === '/api/push/key') {
        const keys = await getVapidKeys();
        const r = await pgPool.query('SELECT count(*)::int AS n FROM push_subscriptions WHERE tenant_id = $1 AND user_key = $2', [tenantId, me]);
        return sendJson(res, 200, { publicKey: keys.publicKey, devices: r.rows[0].n });
      }
      if (req.method === 'POST' && pathname === '/api/push/subscribe') {
        const { value, error } = normalizeSubscription(await readJson(req));
        if (error) return sendJson(res, 400, { error });
        await pgPool.query(
          `INSERT INTO push_subscriptions (tenant_id, user_key, endpoint, p256dh, auth, user_agent) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (endpoint) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, user_key = EXCLUDED.user_key, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
          [tenantId, me, value.endpoint, value.p256dh, value.auth, String(req.headers['user-agent'] || '').slice(0, 300)]);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'POST' && pathname === '/api/push/unsubscribe') {
        const endpoint = String((await readJson(req))?.endpoint || '');
        await pgPool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_key = $2', [endpoint, me]);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'POST' && pathname === '/api/push/test') {
        const sent = await notifyUsers(tenantId, [me], { title: 'HOWTOM 유니버스 알림', body: '알림이 잘 와요. 새 요청이 오면 이렇게 알려 드릴게요.', url: requester.isAdvertiserAccount ? '/advertisers/approvals' : '/work/attendance' });
        return sendJson(res, 200, { sent });
      }
      return sendJson(res, 404, { error: '없는 주소예요.' });
    }

    // ── 업무 > 지출요청 · 근태관리(연차·출퇴근) ─────────────────────────
    if (pathname.startsWith('/api/hr/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!isCompanyStaff(requester)) return sendJson(res, 403, { error: '회사 직원만 쓸 수 있어요.' });
      const tenantId = await getCurrentTenantId();
      await ensureDefaultRoles(tenantId);
      const canManage = canManageHr(requester, hasPermission);
      const me = userKeyOf(requester);
      const myName = actorNameOf(requester);
      const actor = { actorId: requester.id, actorName: myName };
      const q = new URL(req.url, 'http://x').searchParams;
      const ip = plainIp(clientIpFromRequest(req)) || '';
      const validDay = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
      const deny = () => sendJson(res, 403, { error: '인사 담당 역할이 있는 사람만 할 수 있어요.' });

      // 내 오늘 근태 + 권한
      if (req.method === 'GET' && pathname === '/api/hr/me') {
        await touchAttendance(req, requester, true).catch(() => {});
        const officeIps = await loadOfficeIps(tenantId);
        const r = await pgPool.query('SELECT * FROM attendance_days WHERE tenant_id = $1 AND user_key = $2 AND work_date = $3::date', [tenantId, me, hrKstDate()]);
        return sendJson(res, 200, { canManage, name: myName, today: r.rows[0] ? attendanceFromRow(r.rows[0]) : null, myIp: ip, inOffice: ipInOffice(ip, officeIps), officeConfigured: officeIps.length > 0 });
      }
      // 퇴근 버튼: 오늘 퇴근 시각을 남깁니다(다시 누르면 더 늦은 시각으로). 출근은 바꾸지 않아요.
      if (req.method === 'POST' && pathname === '/api/hr/check-out') {
        const r = await pgPool.query(
          `INSERT INTO attendance_days (tenant_id, user_key, user_name, work_date, first_seen_at, first_seen_ip, check_out_at, check_out_ip, last_seen_at, last_seen_ip)
             VALUES ($1,$2,$3,$4::date, now(), $5, now(), $5, now(), $5)
           ON CONFLICT (tenant_id, user_key, work_date) DO UPDATE SET check_out_at = now(), check_out_ip = EXCLUDED.check_out_ip, last_seen_at = now(), last_seen_ip = EXCLUDED.last_seen_ip
           RETURNING *`, [tenantId, me, myName, hrKstDate(), ip || null]);
        await addLog({ action: 'attendance_check_out', userKey: me, ip, ...actor });
        return sendJson(res, 200, { today: attendanceFromRow(r.rows[0]) });
      }
      // 출퇴근 기록: 인사 담당은 모두, 그 외는 나만
      if (req.method === 'GET' && (pathname === '/api/hr/attendance' || pathname === '/api/hr/attendance/export')) {
        const today = hrKstDate();
        const to = validDay(q.get('to')) || today;
        const from = validDay(q.get('from')) || `${to.slice(0, 8)}01`;
        const params = [tenantId, from, to];
        let where = 'tenant_id = $1 AND work_date BETWEEN $2::date AND $3::date';
        if (!canManage) { params.push(me); where += ` AND user_key = $${params.length}`; }
        else if (q.get('user')) { params.push(String(q.get('user')).slice(0, 80)); where += ` AND user_key = $${params.length}`; }
        const r = await pgPool.query(`SELECT * FROM attendance_days WHERE ${where} ORDER BY work_date DESC, user_name LIMIT 5000`, params);
        const items = r.rows.map(x => attendanceFromRow(x, today));
        if (pathname.endsWith('/export')) {
          const t = v => (v ? new Date(new Date(v).getTime() + 9 * 3600000).toISOString().slice(11, 16) : '');
          const rows = [['날짜', '이름', '상태', '출근', '출근 IP', '퇴근', '퇴근 IP', '근무(분)', '처음 접속', '처음 접속 IP', '마지막 사용', '마지막 사용 IP'],
            ...items.map(a => [a.workDate, a.userName, ATTENDANCE_STATUS_LABEL[a.status], t(a.checkInAt), a.checkInIp, t(a.checkOutAt), a.checkOutIp, workedMinutes(a) ?? '', t(a.firstSeenAt), a.firstSeenIp, t(a.lastSeenAt), a.lastSeenIp])];
          const book = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), '출퇴근');
          const buf = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
          const fileName = `출퇴근_${from}_${to}.xlsx`;
          res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="attendance.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}` });
          res.end(buf);
          return true;
        }
        return sendJson(res, 200, { items, from, to, canManage });
      }
      // 사무실 IP 설정(인사 담당)
      if (pathname === '/api/hr/settings') {
        if (!canManage) return deny();
        if (req.method === 'GET') return sendJson(res, 200, { officeIps: await loadOfficeIps(tenantId, true), myIp: ip });
        if (req.method === 'PUT') {
          const { value, error } = normalizeOfficeIps((await readJson(req))?.officeIps);
          if (error) return sendJson(res, 400, { error });
          await pgPool.query(
            `INSERT INTO hr_settings (tenant_id, office_ips, updated_by, updated_at) VALUES ($1,$2,$3,now())
             ON CONFLICT (tenant_id) DO UPDATE SET office_ips = EXCLUDED.office_ips, updated_by = EXCLUDED.updated_by, updated_at = now()`, [tenantId, value, myName]);
          officeIpCache.delete(String(tenantId));
          await addLog({ action: 'hr_office_ips_saved', count: value.length, ...actor });
          return sendJson(res, 200, { officeIps: value, myIp: ip });
        }
      }
      // 처리 기다리는 건수(인사 담당)
      if (req.method === 'GET' && pathname === '/api/hr/pending-count') {
        if (!canManage) return sendJson(res, 200, { expenses: 0, leaves: 0 });
        const r = await pgPool.query(
          `SELECT count(*)::int AS n FROM expense_requests WHERE tenant_id = $1 AND status = 'requested'`, [tenantId]);
        const lv = await pgPool.query(`SELECT * FROM leave_requests WHERE tenant_id = $1 AND status = 'requested'`, [tenantId]);
        const hidden = new Set((await loadHiddenLeavePeople(tenantId)).map(h => h.personKey));
        const active = (await loadHrStaff(tenantId)).filter(x => x.active);
        return sendJson(res, 200, { expenses: r.rows[0].n, leaves: visibleLeaves(lv.rows.map(leaveFromRow), hidden, active).length });
      }
      if (req.method === 'GET' && pathname === '/api/hr/history') {
        if (!canManage) return deny();
        const r = await pgPool.query(
          `SELECT id, action, data, created_at AS "createdAt" FROM activity_logs WHERE tenant_id = $1 AND action = ANY($2::text[]) ORDER BY id DESC LIMIT 100`, [tenantId, HR_HISTORY_ACTIONS]);
        return sendJson(res, 200, { items: r.rows.map(describeHrHistory) });
      }

      // 네이버웍스 지출요청·연차 게시판 백업 가져오기(인사 담당). 브라우저가 zip의 글을 읽어 보내요.
      if (req.method === 'POST' && (pathname === '/api/hr/import/preview' || pathname === '/api/hr/import')) {
        if (!canManage) return deny();
        const body = await readJson(req);
        const posts = Array.isArray(body?.posts) ? body.posts.slice(0, HR_IMPORT_MAX) : [];
        const recentDays = Math.max(0, Math.min(60, Math.round(Number(body?.recentDays) || 0)));
        const parsed = boardPostsToHr(posts);
        const ids = [...parsed.expenses, ...parsed.leaves].map(x => x.postId);
        const ex = ids.length ? await pgPool.query(
          `SELECT source_post_id FROM expense_requests WHERE tenant_id = $1 AND source_post_id = ANY($2::text[])
           UNION SELECT source_post_id FROM leave_requests WHERE tenant_id = $1 AND source_post_id = ANY($2::text[])`, [tenantId, ids]) : { rows: [] };
        const staff = await loadHrStaff(tenantId);
        const plan = planHrImport(parsed, { existing: new Set(ex.rows.map(r => r.source_post_id)), staff, today: hrKstDate(), recentDays });
        const pendingCount = plan.expenses.filter(e => e.status === 'requested').length + plan.leaves.filter(l => l.status === 'requested').length;
        if (pathname.endsWith('/preview')) {
          const byCompany = Object.fromEntries(EXPENSE_COMPANIES.map(c => [c, plan.expenses.filter(e => e.company === c).length]));
          return sendJson(res, 200, {
            total: parsed.expenses.length + parsed.leaves.length, already: plan.already, expenses: plan.expenses.length, leaves: plan.leaves.length,
            byCompany, pending: pendingCount, noAmount: plan.expenses.filter(e => e.amount === null).length, unmatched: plan.unmatched.slice(0, 30),
            expenseSamples: plan.expenses.slice(0, 6).map(e => ({ company: e.company, title: e.title, amount: e.amount, requestedOn: e.requestedOn, requestedBy: e.requestedBy, status: e.status })),
            leaveSamples: plan.leaves.slice(0, 6).map(l => ({ userName: l.userName, kind: l.kind, startOn: l.startOn, endOn: l.endOn, days: l.days, status: l.status })),
          });
        }
        let savedExpenses = 0;
        let savedLeaves = 0;
        const client = await pgPool.connect();
        try {
          await client.query('BEGIN');
          for (const e of plan.expenses) {
            const done = e.status === 'done';
            const ins = await client.query(
              `INSERT INTO expense_requests (tenant_id, company, title, amount, payee, detail, status, requested_by_key, requested_by, requested_on, handled_by, handled_at, source, source_post_id)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,CASE WHEN $11::text IS NULL THEN NULL ELSE $10::date END,'import',$12)
               ON CONFLICT DO NOTHING RETURNING id`,
              [tenantId, e.company, e.title, e.amount, e.payee || null, e.detail || null, e.status, e.requestedByKey, e.requestedBy || null, e.requestedOn || null, done ? '네이버웍스 게시판' : null, e.postId]);
            if (ins.rows[0]) savedExpenses += 1;
          }
          for (const l of plan.leaves) {
            const ok = l.status === 'approved';
            const ins = await client.query(
              `INSERT INTO leave_requests (tenant_id, user_key, user_name, kind, start_on, end_on, days, reason, status, handled_by, handled_at, source, source_post_id, created_at)
               VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8,$9,$10,CASE WHEN $10::text IS NULL THEN NULL ELSE COALESCE($11::date, $5::date) END,'import',$12,COALESCE($11::date::timestamptz, now()))
               ON CONFLICT DO NOTHING RETURNING id`,
              [tenantId, l.userKey, l.userName, l.kind, l.startOn, l.endOn, l.days, l.reason || null, l.status, ok ? '네이버웍스 게시판' : null, l.requestedOn || null, l.postId]);
            if (ins.rows[0]) savedLeaves += 1;
          }
          await client.query('COMMIT');
        } catch (err) { await client.query('ROLLBACK').catch(() => {}); throw err; } finally { client.release(); }
        if (savedExpenses || savedLeaves) await addLog({ action: 'hr_imported', expenses: savedExpenses, leaves: savedLeaves, pending: pendingCount, ...actor });
        return sendJson(res, 200, { expenses: savedExpenses, leaves: savedLeaves, already: plan.already, pending: pendingCount });
      }

      // ---- 지출요청 ----
      const EXP_SELECT = `SELECT e.*, COALESCE((SELECT json_agg(json_build_object('id', a.id, 'name', a.name, 'size', a.size) ORDER BY a.created_at) FROM expense_attachments a WHERE a.request_id = e.id), '[]'::json) AS attachments FROM expense_requests e`;
      const loadExpense = async id => {
        if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
        const r = await pgPool.query(`${EXP_SELECT} WHERE e.id = $1 AND e.tenant_id = $2`, [id, tenantId]);
        return r.rows[0] ? expenseFromRow(r.rows[0]) : null;
      };
      if (req.method === 'GET' && pathname === '/api/hr/expenses') {
        const params = [tenantId];
        let where = 'e.tenant_id = $1';
        if (!canManage) { params.push(me); where += ` AND e.requested_by_key = $${params.length}`; }
        const company = q.get('company');
        if (EXPENSE_COMPANIES.includes(company)) { params.push(company); where += ` AND e.company = $${params.length}`; }
        const r = await pgPool.query(`${EXP_SELECT} WHERE ${where} ORDER BY (e.status = 'requested') DESC, COALESCE(e.requested_on, e.created_at::date) DESC, e.created_at DESC LIMIT 3000`, params);
        return sendJsonCompressed(req, res, 200, { items: r.rows.map(expenseFromRow), canManage, me });
      }
      // 네이버웍스 지출요청 알림 상태·시험(인사 담당만, 설정값 이름만 보여 줘요)
      if (pathname === '/api/hr/expenses/naverworks' && (req.method === 'GET' || req.method === 'POST')) {
        if (!canManage) return sendJson(res, 403, { error: '인사 담당만 쓸 수 있어요.' });
        const cfg = naverWorksConfig(process.env, 'expense');
        if (req.method === 'GET') return sendJson(res, 200, { ready: cfg.ready, missing: cfg.missing });
        try {
          const r = await sendNaverWorksText(`[유니버스] 지출요청 알림 시험이에요. 보낸 사람: ${myName || ''}`, { channel: 'expense' });
          return sendJson(res, 200, r.skipped ? { ok: false, missing: r.missing } : { ok: true });
        } catch (err) { return sendJson(res, 502, { error: err.message }); }
      }
      if (req.method === 'POST' && pathname === '/api/hr/expenses') {
        const body = await readJson(req);
        const { value, error } = normalizeExpenseInput(body);
        if (error) return sendJson(res, 400, { error });
        const files = normalizeAttachments(body?.attachments);
        if (files.error) return sendJson(res, 400, { error: files.error });
        const client = await pgPool.connect();
        let id;
        try {
          await client.query('BEGIN');
          const ins = await client.query(
            `INSERT INTO expense_requests (tenant_id, company, title, amount, due_on, payee, detail, requested_by_key, requested_by, requested_on)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date) RETURNING id`,
            [tenantId, value.company, value.title, value.amount, value.dueOn, value.payee, value.detail, me, myName, hrKstDate()]);
          id = ins.rows[0].id;
          for (const f of files.value) {
            await client.query('INSERT INTO expense_attachments (tenant_id, request_id, name, mime, size, data) VALUES ($1,$2,$3,$4,$5,$6)', [tenantId, id, f.name, f.mime, f.buffer.length, f.buffer]);
          }
          await client.query('COMMIT');
        } catch (err) { await client.query('ROLLBACK').catch(() => {}); throw err; } finally { client.release(); }
        await addLog({ action: 'expense_created', requestId: String(id), title: value.title, company: value.company, amount: value.amount, ...actor });
        userKeysWithPermission(tenantId, 'hr.manage').then(keys => notifyUsers(tenantId, keys, {
          title: `지출요청 · ${myName}`, body: `${value.title}${value.amount ? ` · ${value.amount.toLocaleString('ko-KR')}원` : ''}`, url: '/work/expenses' }, me)).catch(() => {});
        // 네이버웍스 지출요청 대화방 알림(NAVERWORKS_EXPENSE_CHANNEL_ID가 없으면 아무것도 안 해요)
        sendNaverWorksText(expenseAlertText({ id: String(id), ...value }, myName, process.env.APP_PUBLIC_URL), { channel: 'expense' })
          .then(r => { if (r.sent) console.log('[네이버웍스] 지출요청 알림 보냄'); })
          .catch(err => console.warn('[네이버웍스] 지출요청 알림 실패:', err.message));
        return sendJson(res, 201, { item: await loadExpense(String(id)) });
      }
      const attMatch = pathname.match(/^\/api\/hr\/expenses\/([0-9a-f-]{36})\/attachments\/([0-9a-f-]{36})$/i);
      if (req.method === 'GET' && attMatch) {
        const ex = await loadExpense(attMatch[1]);
        if (!ex || (!canManage && ex.requestedByKey !== me)) return sendJson(res, 404, { error: '파일을 찾을 수 없어요.' });
        const a = await pgPool.query('SELECT name, mime, data FROM expense_attachments WHERE id = $1 AND request_id = $2 AND tenant_id = $3', [attMatch[2], attMatch[1], tenantId]);
        if (!a.rows[0]) return sendJson(res, 404, { error: '파일을 찾을 수 없어요.' });
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(a.rows[0].name)}` });
        res.end(a.rows[0].data);
        return true;
      }
      const expMatch = pathname.match(/^\/api\/hr\/expenses\/([0-9a-f-]{36})$/i);
      if (expMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const ex = await loadExpense(expMatch[1]);
        if (!ex) return sendJson(res, 404, { error: '지출요청을 찾을 수 없어요.' });
        if (req.method === 'DELETE') {
          if (!canManage && !(ex.requestedByKey === me && ex.status === 'requested')) return sendJson(res, 403, { error: '처리 전인 내 요청만 지울 수 있어요.' });
          await pgPool.query('DELETE FROM expense_requests WHERE id = $1 AND tenant_id = $2', [ex.id, tenantId]);
          await addLog({ action: 'expense_deleted', requestId: ex.id, title: ex.title, ...actor });
          return sendJson(res, 200, { ok: true });
        }
        if (!canManage) return deny();
        const body = await readJson(req);
        const action = body?.action;
        const reason = String(body?.reason || '').trim().slice(0, 1000);
        const memo = String(body?.memo || '').trim().slice(0, 1000);
        if (action === 'done') {
          await pgPool.query(`UPDATE expense_requests SET status='done', handler_memo=$3, reject_reason=NULL, handled_by=$4, handled_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2`, [ex.id, tenantId, memo || null, myName]);
          await addLog({ action: 'expense_done', requestId: ex.id, title: ex.title, memo, ...actor });
          notifyUsers(tenantId, [ex.requestedByKey], { title: '지출요청 완료', body: `${ex.title}${memo ? ` · ${memo}` : ''}`, url: '/work/expenses' }, me);
        } else if (action === 'rejected') {
          if (!reason) return sendJson(res, 400, { error: '반려 사유를 적어 주세요.' });
          await pgPool.query(`UPDATE expense_requests SET status='rejected', reject_reason=$3, handled_by=$4, handled_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2`, [ex.id, tenantId, reason, myName]);
          await addLog({ action: 'expense_rejected', requestId: ex.id, title: ex.title, reason, ...actor });
          notifyUsers(tenantId, [ex.requestedByKey], { title: '지출요청 반려', body: `${ex.title} · ${reason}`, url: '/work/expenses' }, me);
        } else if (action === 'reopen') {
          await pgPool.query(`UPDATE expense_requests SET status='requested', handled_by=NULL, handled_at=NULL, updated_at=now() WHERE id=$1 AND tenant_id=$2`, [ex.id, tenantId]);
        } else return sendJson(res, 400, { error: '알 수 없는 처리예요.' });
        return sendJson(res, 200, { item: await loadExpense(ex.id) });
      }

      // ---- 연차 ----
      if (req.method === 'GET' && pathname === '/api/hr/leaves') {
        const params = [tenantId];
        let where = 'tenant_id = $1';
        // 직원은 내 요청만(가져온 옛 글은 계정이 없어 이름으로 맞춰요)
        if (!canManage) { params.push(me, String(myName || '').replace(/\s+/g, '')); where += ` AND (user_key = $2 OR (user_key IS NULL AND regexp_replace(user_name, '\\s', '', 'g') = $3))`; }
        const r = await pgPool.query(`SELECT * FROM leave_requests WHERE ${where} ORDER BY (status = 'requested') DESC, start_on DESC, created_at DESC LIMIT 5000`, params);
        let items = r.rows.map(leaveFromRow);
        const year = /^\d{4}$/.test(q.get('year') || '') ? q.get('year') : hrKstDate().slice(0, 4);
        const people = canManage ? (await loadHrStaff(tenantId)).filter(x => x.active) : [{ key: me, name: myName || '' }];
        const activeKeys = new Set(people.map(p => String(p.key)));
        // 숨긴 퇴사자는 표·요청 목록에서 빼요(기록은 그대로). 다시 팀원이 되면 저절로 보여요.
        const hiddenPeople = canManage ? (await loadHiddenLeavePeople(tenantId)).filter(h => !activeKeys.has(h.personKey)) : [];
        const hiddenKeys = new Set(hiddenPeople.map(h => h.personKey));
        items = visibleLeaves(items, hiddenKeys, people);
        const al = await pgPool.query('SELECT person_key, user_name, days FROM leave_allotments WHERE tenant_id = $1 AND year = $2', [tenantId, Number(year)]);
        const allotments = al.rows.map(x => ({ personKey: x.person_key, userName: x.user_name, days: Number(x.days) }))
          .filter(a => canManage || a.personKey === me || a.personKey === leavePersonKey('', myName))
          .filter(a => !hiddenKeys.has(a.personKey));
        let totals = leaveTotals(items, year, { people, allotments });
        if (!canManage) totals = totals.filter(t => t.personKey === me);
        else totals = totals.map(t => ({ ...t, canHide: !activeKeys.has(t.personKey) }));
        const years = [...new Set([hrKstDate().slice(0, 4), ...items.map(l => l.startOn.slice(0, 4))])].filter(Boolean).sort().reverse();
        return sendJsonCompressed(req, res, 200, { items, totals, year, years, canManage, me, hiddenPeople });
      }
      // 퇴사자 숨기기·다시 보이기(인사 담당). 지금 쓰는 팀원은 숨길 수 없어요.
      if (req.method === 'PUT' && pathname === '/api/hr/leave-hidden') {
        if (!canManage) return deny();
        const { value, error } = normalizeLeaveHideInput(await readJson(req));
        if (error) return sendJson(res, 400, { error });
        if (value.hidden && (await loadHrStaff(tenantId)).some(x => x.active && String(x.key) === value.personKey)) return sendJson(res, 400, { error: '지금 쓰는 팀원은 숨길 수 없어요.' });
        await pgPool.query(
          `INSERT INTO leave_hidden_people (tenant_id, person_key, user_name, hidden, updated_by) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (tenant_id, person_key) DO UPDATE SET hidden = EXCLUDED.hidden, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [tenantId, value.personKey, value.userName, value.hidden, myName]);
        await addLog({ action: value.hidden ? 'leave_person_hidden' : 'leave_person_shown', userName: value.userName, ...actor });
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'PUT' && pathname === '/api/hr/leave-allotments') {
        if (!canManage) return deny();
        const { value, error } = normalizeAllotmentInput(await readJson(req), hrKstDate().slice(0, 4));
        if (error) return sendJson(res, 400, { error });
        if (value.days === null) await pgPool.query('DELETE FROM leave_allotments WHERE tenant_id = $1 AND year = $2 AND person_key = $3', [tenantId, value.year, value.personKey]);
        else await pgPool.query(
          `INSERT INTO leave_allotments (tenant_id, year, person_key, user_name, days, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6,now())
           ON CONFLICT (tenant_id, year, person_key) DO UPDATE SET days = EXCLUDED.days, user_name = EXCLUDED.user_name, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [tenantId, value.year, value.personKey, value.userName, value.days, myName]);
        await addLog({ action: 'leave_allotment_saved', year: value.year, userName: value.userName, days: value.days, ...actor });
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'POST' && pathname === '/api/hr/leaves') {
        const { value, error } = normalizeLeaveInput(await readJson(req));
        if (error) return sendJson(res, 400, { error });
        const r = await pgPool.query(
          `INSERT INTO leave_requests (tenant_id, user_key, user_name, kind, start_on, end_on, days, reason) VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8) RETURNING *`,
          [tenantId, me, myName, value.kind, value.startOn, value.endOn, value.days, value.reason]);
        await addLog({ action: 'leave_created', requestId: String(r.rows[0].id), userName: myName, kind: value.kind, startOn: value.startOn, endOn: value.endOn, days: value.days, ...actor });
        userKeysWithPermission(tenantId, 'hr.manage').then(keys => notifyUsers(tenantId, keys, {
          title: `연차 요청 · ${myName}`, body: `${value.startOn}${value.endOn !== value.startOn ? ` ~ ${value.endOn}` : ''} · ${value.days}일${value.reason ? ` · ${value.reason}` : ''}`, url: '/work/attendance/leave' }, me)).catch(() => {});
        return sendJson(res, 201, { item: leaveFromRow(r.rows[0]) });
      }
      const leaveMatch = pathname.match(/^\/api\/hr\/leaves\/([0-9a-f-]{36})$/i);
      if (leaveMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const cur = await pgPool.query('SELECT * FROM leave_requests WHERE id = $1 AND tenant_id = $2', [leaveMatch[1], tenantId]);
        if (!cur.rows[0]) return sendJson(res, 404, { error: '연차 요청을 찾을 수 없어요.' });
        const lv = leaveFromRow(cur.rows[0]);
        if (req.method === 'DELETE') {
          if (!canManage && !(lv.userKey === me && lv.status === 'requested')) return sendJson(res, 403, { error: '승인 전인 내 요청만 지울 수 있어요.' });
          await pgPool.query('DELETE FROM leave_requests WHERE id = $1 AND tenant_id = $2', [lv.id, tenantId]);
          await addLog({ action: 'leave_deleted', requestId: lv.id, userName: lv.userName, ...actor });
          return sendJson(res, 200, { ok: true });
        }
        if (!canManage) return deny();
        const body = await readJson(req);
        const reason = String(body?.reason || '').trim().slice(0, 1000);
        if (body?.action === 'approved') {
          await pgPool.query(`UPDATE leave_requests SET status='approved', reject_reason=NULL, handled_by=$3, handled_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2`, [lv.id, tenantId, myName]);
          await addLog({ action: 'leave_approved', requestId: lv.id, userName: lv.userName, startOn: lv.startOn, days: lv.days, ...actor });
          notifyUsers(tenantId, [lv.userKey], { title: '연차 승인', body: `${lv.startOn}${lv.endOn !== lv.startOn ? ` ~ ${lv.endOn}` : ''} · ${lv.days}일`, url: '/work/attendance/leave' }, me);
        } else if (body?.action === 'rejected') {
          if (!reason) return sendJson(res, 400, { error: '반려 사유를 적어 주세요.' });
          await pgPool.query(`UPDATE leave_requests SET status='rejected', reject_reason=$3, handled_by=$4, handled_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2`, [lv.id, tenantId, reason, myName]);
          await addLog({ action: 'leave_rejected', requestId: lv.id, userName: lv.userName, reason, ...actor });
          notifyUsers(tenantId, [lv.userKey], { title: '연차 반려', body: `${lv.startOn} · ${reason}`, url: '/work/attendance/leave' }, me);
        } else if (body?.action === 'reopen') {
          await pgPool.query(`UPDATE leave_requests SET status='requested', handled_by=NULL, handled_at=NULL, updated_at=now() WHERE id=$1 AND tenant_id=$2`, [lv.id, tenantId]);
        } else return sendJson(res, 400, { error: '알 수 없는 처리예요.' });
        const after = await pgPool.query('SELECT * FROM leave_requests WHERE id = $1', [lv.id]);
        return sendJson(res, 200, { item: leaveFromRow(after.rows[0]) });
      }
      return sendJson(res, 404, { error: '없는 주소예요.' });
    }

    if (pathname === '/api/settlement' || pathname.startsWith('/api/settlement/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canViewSettlement(requester, hasPermission)) return sendJson(res, 403, { error: '정산은 대표님과 정산 담당 권한이 있는 사람만 볼 수 있어요.' });
      const canEdit = canEditLedger(requester, hasPermission);
      const tenantId = await getCurrentTenantId();
      const actor = { actorId: requester.id, actorName: actorNameOf(requester) };
      const loadLedger = async () => {
        const e = await pgPool.query(
          `SELECT e.*, p.name AS partner_name, p.kind AS partner_kind FROM ad_ledger_entries e LEFT JOIN ad_ledger_partners p ON p.id = e.partner_id WHERE e.tenant_id = $1`, [tenantId]);
        const p = await pgPool.query(`SELECT id, name, kind, rates, pay_mode, to_char(ended_on, 'YYYY-MM-DD') AS ended_on,
            (SELECT count(*)::int FROM ad_ledger_entries x WHERE x.partner_id = ad_ledger_partners.id AND x.status = 'active') AS active_count
            FROM ad_ledger_partners WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
        return {
          entries: e.rows.map(entryFromRow),
          partners: p.rows.map(x => ({ id: String(x.id), name: x.name, kind: x.kind, rates: x.rates || {}, payMode: x.pay_mode || '', endedOn: x.ended_on || '', activeCount: x.active_count })),
        };
      };
      const loadMonth = async month => {
        const m = await pgPool.query('SELECT * FROM settlement_months WHERE tenant_id = $1 AND month = $2', [tenantId, month]);
        if (!m.rows[0]) return null;
        const row = m.rows[0];
        const items = await pgPool.query('SELECT * FROM settlement_items WHERE month_id = $1 ORDER BY source, created_at, id', [row.id]);
        const tax = await pgPool.query('SELECT * FROM settlement_tax_items WHERE month_id = $1 ORDER BY media, account_name, id', [row.id]);
        return {
          id: String(row.id), month: row.month, status: row.status, houseRates: row.house_rates || {}, rules: row.rules || {}, files: row.files || {},
          result: row.result || null, closedBy: row.closed_by || '', closedAt: row.closed_at,
          items: items.rows.map(i => ({
            id: String(i.id), source: i.source, media: i.media, product: i.product, advertiserName: i.advertiser_name, accountNo: i.account_no,
            amount: Number(i.amount), vat: Number(i.vat), houseRate: i.house_rate === null ? null : Number(i.house_rate),
            houseFee: i.house_fee === null || i.house_fee === undefined ? null : Number(i.house_fee), entryId: i.entry_id ? String(i.entry_id) : '', memo: i.memo || '',
          })),
          taxItems: tax.rows.map(t => ({
            id: String(t.id), media: t.media, product: t.product, accountNo: t.account_no, accountName: t.account_name, supply: Number(t.supply), vat: Number(t.vat),
            total: Number(t.total), status: t.status, memo: t.memo || '',
          })),
        };
      };
      const view = async month => {
        const m = await loadMonth(month);
        if (!m) return null;
        if (m.status === 'closed' && m.result) return { month: { ...m, result: undefined }, computed: m.result, canEdit };
        const ledger = await loadLedger();
        const computed = computeSettlement(m, ledger.entries, ledger.partners);
        return { month: { ...m, result: undefined }, computed, canEdit };
      };

      if (req.method === 'GET' && pathname === '/api/settlement/months') {
        const r = await pgPool.query(
          `SELECT m.month, m.status, m.files, m.closed_at, (SELECT count(*)::int FROM settlement_items i WHERE i.month_id = m.id) AS items,
              (SELECT coalesce(sum(amount),0)::bigint FROM settlement_items i WHERE i.month_id = m.id) AS amount
             FROM settlement_months m WHERE m.tenant_id = $1 ORDER BY m.month DESC`, [tenantId]);
        return sendJson(res, 200, { items: r.rows.map(x => ({ month: x.month, status: x.status, files: x.files || {}, closedAt: x.closed_at, items: x.items, amount: Number(x.amount) })), canEdit });
      }
      if (req.method === 'GET' && pathname === '/api/settlement/partners') {
        const ledger = await loadLedger();
        return sendJson(res, 200, { partners: ledger.partners, media: SETTLEMENT_MEDIA, canEdit });
      }
      const monthMatch = pathname.match(/^\/api\/settlement\/months\/(20\d{2}-\d{2})(?:\/(.+))?$/);
      if (req.method === 'GET' && monthMatch && !monthMatch[2]) {
        const v = await view(monthMatch[1]);
        return v ? sendJsonCompressed(req, res, 200, v) : sendJson(res, 404, { error: '이 달의 정산이 아직 없어요.' });
      }
      if (req.method === 'GET' && monthMatch && monthMatch[2] === 'export') {
        const v = await view(monthMatch[1]);
        if (!v) return sendJson(res, 404, { error: '이 달의 정산이 아직 없어요.' });
        const book = XLSX.utils.book_new();
        for (const [name, rows] of settlementSheets(v.month, v.computed)) {
          const sheet = XLSX.utils.aoa_to_sheet(rows);
          sheet['!cols'] = (rows[2] || rows[0] || []).map(() => ({ wch: 16 }));
          XLSX.utils.book_append_sheet(book, sheet, name);
        }
        const out = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
        const fileName = `정산_${monthMatch[1]}.xlsx`;
        res.writeHead(200, {
          ...SECURITY_HEADERS, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="settlement.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        });
        res.end(out);
        return;
      }
      if (!canEdit) return sendJson(res, 403, { error: '정산을 고칠 권한이 없어요(광고주 관리 권한 필요).' });

      // 하우투엠 수수료정산 엑셀(사람마다 정산내역서)에서 율·구분·지급 방식·계정 예외를 읽어 장부의 빈 칸만 채움. apply가 아니면 미리보기만
      if (req.method === 'POST' && pathname === '/api/settlement/rates-import') {
        const body = await readJson(req);
        const sheets = (Array.isArray(body?.sheets) ? body.sheets : []).slice(0, 80)
          .map(sh => ({ name: String(sh?.name || '').slice(0, 60), rows: (Array.isArray(sh?.rows) ? sh.rows : []).slice(0, 600).map(r => (Array.isArray(r) ? r.slice(0, 40).map(c => String(c ?? '').slice(0, 300)) : [])) }));
        const parsed = parsePayoutWorkbook(sheets);
        if (!parsed.people.length) return sendJson(res, 400, { error: '정산내역서(지급구분·지급기준이 있는 시트)를 찾지 못했어요. 하우투엠 수수료정산 엑셀을 올려 주세요.' });
        const ledger = await loadLedger();
        const plan = planRateImport(parsed, ledger.partners, ledger.entries);
        const fileName = String(body?.fileName || '').slice(0, 120);
        if (body?.apply === true) {
          const client = await pgPool.connect();
          try {
            await client.query('BEGIN');
            for (const p of plan.partners) {
              const s = p.set;
              if (!s.kind && !s.payMode && !s.rates) continue;
              await client.query(
                `UPDATE ad_ledger_partners SET kind = COALESCE($3, kind), pay_mode = COALESCE($4, pay_mode), rates = COALESCE($5::jsonb, rates), updated_at = now()
                  WHERE id = $1 AND tenant_id = $2`,
                [p.id, tenantId, s.kind || null, s.payMode || null, s.rates ? JSON.stringify(s.rates) : null]);
            }
            for (const e of plan.entries) {
              const s = e.set;
              if (!Object.keys(s).length) continue;
              await client.query(
                `UPDATE ad_ledger_entries SET partner_rate = COALESCE($3, partner_rate), commission_recipient = COALESCE($4, commission_recipient),
                    commission_mode = COALESCE($5, commission_mode), commission_rate = COALESCE($6, commission_rate), updated_at = now()
                  WHERE id = $1 AND tenant_id = $2`,
                [e.id, tenantId, s.partnerRate ?? null, s.commissionRecipient ?? null, s.commissionMode ?? null, s.commissionRate ?? null]);
            }
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
          } finally { client.release(); }
          const partnersFilled = plan.partners.filter(p => Object.keys(p.set).length).length;
          const entriesFilled = plan.entries.filter(e => Object.keys(e.set).length).length;
          await addLog({ action: 'settlement_rates_imported', fileName, partners: partnersFilled, entries: entriesFilled, ...actor });
          const after = await loadLedger();
          return sendJson(res, 200, { applied: true, plan, partners: after.partners });
        }
        return sendJson(res, 200, { applied: false, plan });
      }

      const ratesMatch = pathname.match(/^\/api\/settlement\/partners\/([0-9a-f-]{36})$/i);
      if (req.method === 'PUT' && ratesMatch) {
        const { value, error } = normalizePartnerRates(await readJson(req));
        if (error) return sendJson(res, 400, { error });
        const r = await pgPool.query('UPDATE ad_ledger_partners SET rates=$3, pay_mode=$4, updated_at=now() WHERE id=$1 AND tenant_id=$2 RETURNING name',
          [ratesMatch[1], tenantId, JSON.stringify(value.rates), value.payMode || null]);
        if (!r.rows[0]) return sendJson(res, 404, { error: '영업 경로를 찾을 수 없어요.' });
        await addLog({ action: 'settlement_rates_saved', partnerName: r.rows[0].name, ...actor });
        const ledger = await loadLedger();
        return sendJson(res, 200, { partners: ledger.partners });
      }
      if (req.method === 'POST' && pathname === '/api/settlement/months') {
        const month = validMonth((await readJson(req)).month);
        if (!month) return sendJson(res, 400, { error: '월을 골라 주세요(예: 2026-11).' });
        await pgPool.query(`INSERT INTO settlement_months (tenant_id, month, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [tenantId, month, actor.actorName]);
        return sendJson(res, 200, await view(month));
      }
      if (!monthMatch) return sendJson(res, 404, { error: '없는 요청입니다.' });
      const month = monthMatch[1];
      const sub = monthMatch[2] || '';
      const m = await loadMonth(month);
      if (!m) return sendJson(res, 404, { error: '이 달의 정산이 아직 없어요.' });
      if (sub === 'reopen' && req.method === 'POST') {
        await pgPool.query(`UPDATE settlement_months SET status='open', result=NULL, closed_by=NULL, closed_at=NULL, updated_at=now() WHERE id=$1`, [m.id]);
        await addLog({ action: 'settlement_reopened', month, ...actor });
        return sendJson(res, 200, await view(month));
      }
      if (m.status === 'closed') return sendJson(res, 409, { error: '마감한 달이에요. 고치려면 먼저 마감을 풀어 주세요.' });
      if (sub === 'close' && req.method === 'POST') {
        const ledger = await loadLedger();
        const computed = computeSettlement(m, ledger.entries, ledger.partners);
        await pgPool.query(`UPDATE settlement_months SET status='closed', result=$2, closed_by=$3, closed_at=now(), updated_at=now() WHERE id=$1`,
          [m.id, JSON.stringify(computed), actor.actorName]);
        await addLog({ action: 'settlement_closed', month, ...actor });
        return sendJson(res, 200, await view(month));
      }
      // 애드이피션시 통합 정산내역서(구글·크리테오): 엑셀의 시트들을 받아 "계정상세"를 읽고, 이 달의 애드이피션시 줄을 새로 바꿈
      if (sub === 'upload-adefficiency' && req.method === 'POST') {
        const body = await readJson(req);
        const sheets = (Array.isArray(body?.sheets) ? body.sheets : []).slice(0, 20)
          .map(sh => ({ name: String(sh?.name || '').slice(0, 60), rows: (Array.isArray(sh?.rows) ? sh.rows : []).slice(0, 5000).map(r => (Array.isArray(r) ? r.slice(0, 40).map(c => String(c ?? '').slice(0, 300)) : [])) }));
        const parsed = parseAdEfficiencyWorkbook(sheets);
        if (!parsed.kind) return sendJson(res, 400, { error: '애드이피션시 정산내역서의 "계정상세" 시트(매체·ID·광고주명·광고비·수수료 머리줄)를 찾지 못했어요.' });
        if (parsed.month && parsed.month !== month) return sendJson(res, 400, { error: `파일은 ${parsed.month.replace('-', '년 ')}월분이에요. ${month.replace('-', '년 ')}월 정산에 올리려면 맞는 달의 파일을 골라 주세요.` });
        const client = await pgPool.connect();
        let count = 0;
        try {
          await client.query('BEGIN');
          await client.query(`DELETE FROM settlement_items WHERE month_id = $1 AND source = 'adefficiency'`, [m.id]);
          for (const it of parsed.items) {
            await client.query(
              `INSERT INTO settlement_items (tenant_id, month_id, source, media, product, advertiser_name, account_no, amount, vat, house_rate, house_fee, memo, created_by)
               VALUES ($1,$2,'adefficiency',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
              [tenantId, m.id, it.media, it.product, it.advertiserName, it.accountNo, it.amount, it.vat, it.houseRate, it.houseFee, it.memo || null, actor.actorName]);
            count += 1;
          }
          const files = { ...m.files, adeff: { name: String(body.fileName || '').slice(0, 120), at: new Date().toISOString(), by: actor.actorName, count } };
          await client.query('UPDATE settlement_months SET files=$2, updated_at=now() WHERE id=$1', [m.id, JSON.stringify(files)]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        await addLog({ action: 'settlement_uploaded', month, fileLabel: '애드이피션시', count, ...actor });
        return sendJson(res, 200, { ...(await view(month)), uploaded: { kind: 'adeff', label: '애드이피션시', count } });
      }
      if (sub === 'upload' && req.method === 'POST') {
        const body = await readJson(req);
        const rows = Array.isArray(body.rows) ? body.rows.slice(0, 20000).map(r => (Array.isArray(r) ? r.slice(0, 60).map(c => String(c ?? '').slice(0, 300)) : [])) : [];
        const parsed = parseProtelcomTable(rows);
        if (!parsed.kind) return sendJson(res, 400, { error: '프로텔컴 정산·수수료정산·세금계산서 위임 파일 중 어느 것인지 알아보지 못했어요. 머리줄(매체·상품·광고주·계정·광고금액 등)이 있는 파일인지 확인해 주세요. 애드이피션시 정산내역서는 아래 "애드이피션시 파일" 칸에 올려 주세요.' });
        if (parsed.month && parsed.month !== month) return sendJson(res, 400, { error: `파일은 ${parsed.month.replace('-', '년 ')}월분이에요. ${month.replace('-', '년 ')}월 정산에 올리려면 맞는 달의 파일을 골라 주세요.` });
        const fileLabel = { spend: '정산', rates: '수수료정산', tax: '세금계산서 위임' }[parsed.kind];
        const client = await pgPool.connect();
        let count = 0;
        try {
          await client.query('BEGIN');
          if (parsed.kind === 'spend') {
            await client.query(`DELETE FROM settlement_items WHERE month_id = $1 AND source = 'protelcom'`, [m.id]);
            for (const it of parsed.items) {
              await client.query(
                `INSERT INTO settlement_items (tenant_id, month_id, source, media, product, advertiser_name, account_no, amount, vat, created_by)
                 VALUES ($1,$2,'protelcom',$3,$4,$5,$6,$7,$8,$9)`,
                [tenantId, m.id, it.media, it.product, it.advertiserName, it.accountNo, it.amount, it.vat, actor.actorName]);
              count += 1;
            }
          } else if (parsed.kind === 'rates') {
            await client.query('UPDATE settlement_months SET house_rates=$2 WHERE id=$1', [m.id, JSON.stringify(parsed.rates)]);
            count = Object.keys(parsed.rates).length;
          } else {
            // 다시 올려도 이미 적어 둔 발행 상태·메모는 계정·광고명이 같으면 그대로 둡니다.
            const keep = new Map(m.taxItems.map(t => [`${t.accountNo}|${t.product}|${t.supply}`, t]));
            await client.query('DELETE FROM settlement_tax_items WHERE month_id = $1', [m.id]);
            for (const it of parsed.items) {
              const old = keep.get(`${it.accountNo}|${it.product}|${it.supply}`);
              await client.query(
                `INSERT INTO settlement_tax_items (tenant_id, month_id, media, product, account_no, account_name, supply, vat, total, status, memo, updated_by)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
                [tenantId, m.id, it.media, it.product, it.accountNo, it.accountName, it.supply, it.vat, it.total, old?.status || 'pending', old?.memo || it.memo || null, actor.actorName]);
              count += 1;
            }
          }
          const files = { ...m.files, [parsed.kind]: { name: String(body.fileName || '').slice(0, 120), at: new Date().toISOString(), by: actor.actorName, count } };
          await client.query('UPDATE settlement_months SET files=$2, updated_at=now() WHERE id=$1', [m.id, JSON.stringify(files)]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        await addLog({ action: 'settlement_uploaded', month, fileLabel, count, ...actor });
        return sendJson(res, 200, { ...(await view(month)), uploaded: { kind: parsed.kind, label: fileLabel, count } });
      }
      if (sub === 'items' && req.method === 'POST') {
        const { value, error } = normalizeManualItem(await readJson(req));
        if (error) return sendJson(res, 400, { error });
        await pgPool.query(
          `INSERT INTO settlement_items (tenant_id, month_id, source, media, product, advertiser_name, account_no, amount, vat, house_rate, entry_id, memo, created_by)
           VALUES ($1,$2,'manual',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [tenantId, m.id, value.media, value.product, value.advertiserName, value.accountNo, value.amount, value.vat, value.houseRate, value.entryId, value.memo || null, actor.actorName]);
        return sendJson(res, 200, await view(month));
      }
      const itemMatch = sub.match(/^items\/([0-9a-f-]{36})$/i);
      if (itemMatch && req.method === 'DELETE') {
        await pgPool.query(`DELETE FROM settlement_items WHERE id = $1 AND month_id = $2 AND source = 'manual'`, [itemMatch[1], m.id]);
        return sendJson(res, 200, await view(month));
      }
      if (itemMatch && req.method === 'PATCH') {
        // 장부와 못 맞춘 줄을 장부 계정에 직접 잇기(entryId), 메모
        const body = await readJson(req);
        const entryId = /^[0-9a-f-]{36}$/i.test(String(body.entryId || '')) ? String(body.entryId) : null;
        await pgPool.query('UPDATE settlement_items SET entry_id=$3, memo=COALESCE($4, memo) WHERE id=$1 AND month_id=$2',
          [itemMatch[1], m.id, entryId, body.memo === undefined ? null : String(body.memo).slice(0, 300)]);
        return sendJson(res, 200, await view(month));
      }
      const taxMatch = sub.match(/^tax\/([0-9a-f-]{36})$/i);
      if (taxMatch && req.method === 'PATCH') {
        const body = await readJson(req);
        const status = TAX_STATUSES.includes(body.status) ? body.status : 'pending';
        await pgPool.query('UPDATE settlement_tax_items SET status=$3, memo=$4, updated_by=$5, updated_at=now() WHERE id=$1 AND month_id=$2',
          [taxMatch[1], m.id, status, String(body.memo ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null, actor.actorName]);
        return sendJson(res, 200, await view(month));
      }
      if (sub === 'rules' && req.method === 'PUT') {
        const body = await readJson(req);
        const rules = {};
        for (const k of Object.keys(DEFAULT_ALLOWANCE_RULES)) {
          const n = Number(body?.rules?.[k]);
          if (body?.rules?.[k] !== undefined && body?.rules?.[k] !== '' && Number.isFinite(n) && n >= 0) rules[k] = n;
        }
        const houseRates = {};
        for (const [k, v] of Object.entries(body?.houseRates || {})) { const n = Number(v); if (Number.isFinite(n) && n >= 0 && n <= 100) houseRates[String(k).slice(0, 60)] = n; }
        await pgPool.query('UPDATE settlement_months SET rules=$2, house_rates=$3, updated_at=now() WHERE id=$1', [m.id, JSON.stringify(rules), JSON.stringify(houseRates)]);
        return sendJson(res, 200, await view(month));
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }

    if (pathname.startsWith('/api/advertiser-accounts')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();

      if (req.method === 'GET' && pathname === '/api/advertiser-accounts') {
        if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
        const q = new URL(req.url, 'http://x').searchParams;
        const advertiserId = q.get('advertiserId');
        if (advertiserId && !canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        // 광고주 계정 = is_advertiser_account=true인 app_users. advertiser_ids는 항상
        // 정확히 그 광고주 1곳입니다(팀원과 달리 여러 광고주를 담당하지 않음).
        const rows = await pgPool.query(
          `SELECT u.id, u.email, u.name, u.status, m.advertiser_ids, u.last_login_at, u.created_at
           FROM app_users u JOIN app_memberships m ON m.user_id = u.id
           WHERE u.tenant_id = $1 AND u.is_advertiser_account = true ORDER BY u.created_at DESC`,
          [tenantId]
        );
        const withAdvName = await Promise.all(rows.rows.map(async r => {
          const advId = (r.advertiser_ids || [])[0];
          const adv = advId ? await pgPool.query('SELECT name FROM advertisers WHERE id=$1', [advId]) : { rows: [] };
          return { id: r.id, email: r.email, name: r.name, status: r.status, advertiser_id: advId || null, advertiser_name: adv.rows[0]?.name || '', last_login_at: r.last_login_at, created_at: r.created_at };
        }));
        const filtered = advertiserId ? withAdvName.filter(r => r.advertiser_id === advertiserId) : withAdvName;
        const accessible = filtered.filter(r => canAccessAdvertiser(requester, r.advertiser_id));
        return sendJson(res, 200, { items: accessible });
      }
      // ── 로그인 화면에서 가입 신청한 사람(승인 대기)을 광고주 계정으로 승인 ──
      // 승인하면 고른 광고주 1곳만 보는 포털 계정이 됩니다(is_advertiser_account=true, 역할 '광고주').
      // 팀원 관리(설정)와 이 화면(광고주 > 포털 계정) 양쪽에서 씁니다.
      if (req.method === 'GET' && pathname === '/api/advertiser-accounts/signups') {
        if (!hasPermission(requester, 'advertisers.manage') && !hasPermission(requester, 'admin.users.manage')) return sendJson(res, 403, { error: '광고주 관리 권한이 필요합니다.' });
        const rows = await pgPool.query(
          `SELECT id, email, name, created_at FROM app_users WHERE tenant_id=$1 AND status='pending' AND is_advertiser_account=false ORDER BY created_at ASC`, [tenantId]);
        return sendJson(res, 200, { items: rows.rows });
      }
      const signupApproveMatch = pathname.match(/^\/api\/advertiser-accounts\/signups\/([^/]+)\/approve$/);
      if (req.method === 'POST' && signupApproveMatch) {
        if (!hasPermission(requester, 'advertisers.manage') && !hasPermission(requester, 'admin.users.manage')) return sendJson(res, 403, { error: '광고주 관리 권한이 필요합니다.' });
        if (requester.isAdvertiserAccount) return sendJson(res, 403, { error: '회사 직원만 승인할 수 있습니다.' });
        const targetId = decodeURIComponent(signupApproveMatch[1]);
        const body = await readJson(req);
        const advertiserId = advertiserIdForApproval(body);
        if (!advertiserId) return sendJson(res, 400, { error: ADVERTISER_REQUIRED_ERROR });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const adv = await pgPool.query('SELECT id, name FROM advertisers WHERE id::text=$1 AND tenant_id=$2', [advertiserId, tenantId]);
        if (!adv.rows.length) return sendJson(res, 400, { error: '광고주를 찾을 수 없습니다.' });
        const cur = await pgPool.query('SELECT id, email, name, status, is_advertiser_account FROM app_users WHERE id::text=$1 AND tenant_id=$2', [targetId, tenantId]);
        if (!cur.rows.length) return sendJson(res, 404, { error: '가입 신청을 찾을 수 없습니다.' });
        if (cur.rows[0].status !== 'pending' || cur.rows[0].is_advertiser_account) return sendJson(res, 409, { error: '이미 처리된 가입 신청입니다.' });
        const roleId = await ensureAdvertiserRole(tenantId);
        const client = await pgPool.connect();
        try {
          await client.query('BEGIN');
          const upd = await client.query(
            `UPDATE app_users SET status='active', is_advertiser_account=true, updated_at=now()
              WHERE id=$1 AND tenant_id=$2 AND status='pending' AND is_advertiser_account=false RETURNING id`, [cur.rows[0].id, tenantId]);
          if (!upd.rows.length) { await client.query('ROLLBACK'); return sendJson(res, 409, { error: '이미 처리된 가입 신청입니다.' }); }
          await client.query(
            `INSERT INTO app_memberships (tenant_id, user_id, role_ids, advertiser_ids) VALUES ($1,$2,$3,$4)
             ON CONFLICT (user_id) DO UPDATE SET role_ids = EXCLUDED.role_ids, advertiser_ids = EXCLUDED.advertiser_ids, updated_at = now()`,
            [tenantId, cur.rows[0].id, [roleId], [adv.rows[0].id]]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        await addLog({ action: 'signup_approved', kind: 'advertiser', advertiserId: String(adv.rows[0].id), advertiserName: adv.rows[0].name, email: cur.rows[0].email, targetUserId: cur.rows[0].id, actorId: requester.id, actorName: actorNameOf(requester), result: 'success' });
        return sendJson(res, 200, { ok: true, id: cur.rows[0].id, email: cur.rows[0].email, name: cur.rows[0].name, advertiser_id: String(adv.rows[0].id), advertiser_name: adv.rows[0].name });
      }
      if (req.method === 'POST' && pathname === '/api/advertiser-accounts') {
        if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
        const body = await readJson(req);
        const advertiserId = cleanText(body.advertiserId || '', 120);
        const email = cleanText(body.email || '', 200).toLowerCase();
        const name = cleanText(body.name || '', 100);
        if (!advertiserId) return sendJson(res, 400, { error: 'advertiserId가 필요합니다.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        if (!email || !email.includes('@')) return sendJson(res, 400, { error: '올바른 이메일을 입력하세요.' });
        if (!name) return sendJson(res, 400, { error: '이름을 입력하세요.' });
        const initialPassword = String(body.initialPassword || '');
        if (!initialPassword || initialPassword.length < 8) return sendJson(res, 400, { error: '초기 비밀번호는 8자 이상이어야 합니다.' });
        try {
          // 거절된 가입 신청이면 지우고 진행합니다. 팀원 계정으로 이미 등록된 이메일인지 먼저 확인합니다.
          await freeRejectedSignup(tenantId, email);
          const existing = await pgPool.query(
            `SELECT is_advertiser_account, status FROM app_users WHERE tenant_id=$1 AND lower(email)=lower($2)`,
            [tenantId, email]
          );
          if (existing.rows[0]) {
            if (existing.rows[0].is_advertiser_account) {
              return sendJson(res, 409, { error: '이미 등록된 광고주 포털 계정입니다.' });
            } else if (existing.rows[0].status === 'pending') {
              return sendJson(res, 409, { error: PENDING_SIGNUP_FOR_ADVERTISER_MSG });
            } else {
              return sendJson(res, 409, { error: '이 이메일은 팀원 계정으로 이미 등록되어 있습니다. 팀원 계정으로 콘텐츠 제작소에 직접 로그인할 수 있습니다.' });
            }
          }
          const roleId = await ensureAdvertiserRole(tenantId);
          const insert = await pgPool.query(
            `INSERT INTO app_users (tenant_id, email, password_hash, name, status, is_advertiser_account)
             VALUES ($1,$2,$3,$4,'active',true) RETURNING id, email, name, status, created_at`,
            [tenantId, email, hashUserPassword(initialPassword), name]
          );
          const user = insert.rows[0];
          await pgPool.query(
            `INSERT INTO app_memberships (tenant_id, user_id, role_ids, advertiser_ids) VALUES ($1,$2,$3,$4)`,
            [tenantId, user.id, [roleId], [advertiserId]]
          );
          addLog({ action: 'advertiser_account_create', advertiserId, email, actorId: requester.id, actorName: actorNameOf(requester) });
          return sendJson(res, 201, { ...user, advertiser_id: advertiserId });
        } catch (error) {
          if (String(error?.message || '').includes('duplicate')) return sendJson(res, 409, { error: '이미 등록된 이메일입니다.' });
          throw error;
        }
      }
      // 이 광고주 계정의 모든 로그인을 지금 끊기(계정은 그대로, 다시 로그인하면 됨).
      const advertiserSignOutMatch = pathname.match(/^\/api\/advertiser-accounts\/([^/]+)\/sign-out$/);
      if (req.method === 'POST' && advertiserSignOutMatch) {
        if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
        const accountId = advertiserSignOutMatch[1];
        const existing = await pgPool.query(
          `SELECT u.email, m.advertiser_ids FROM app_users u JOIN app_memberships m ON m.user_id=u.id WHERE u.id::text=$1 AND u.tenant_id=$2 AND u.is_advertiser_account=true`,
          [accountId, tenantId]
        );
        if (!existing.rows[0]) return sendJson(res, 404, { error: '계정을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(requester, (existing.rows[0].advertiser_ids || [])[0])) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        await pgPool.query(`UPDATE app_users SET session_revoked_at=now(), updated_at=now() WHERE id::text=$1 AND tenant_id=$2 AND is_advertiser_account=true`, [accountId, tenantId]);
        await addLog({ action: 'sessions_revoked', advertiserId: String((existing.rows[0].advertiser_ids || [])[0] || ''), email: existing.rows[0].email, targetUserId: accountId, actorId: requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, { ok: true });
      }
      const advertiserAccountMatch = pathname.match(/^\/api\/advertiser-accounts\/([^/]+)$/);
      if (req.method === 'PATCH' && advertiserAccountMatch) {
        if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
        const accountId = advertiserAccountMatch[1];
        const existing = await pgPool.query(
          `SELECT u.email, u.name, m.advertiser_ids FROM app_users u JOIN app_memberships m ON m.user_id=u.id WHERE u.id=$1 AND u.tenant_id=$2 AND u.is_advertiser_account=true`,
          [accountId, tenantId]
        );
        if (!existing.rows[0]) return sendJson(res, 404, { error: '계정을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(requester, (existing.rows[0].advertiser_ids || [])[0])) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const body = await readJson(req);
        // 볼 광고주 바꾸기: 광고주 계정은 항상 광고주 1곳만 봅니다(예전 팀원 관리 > 역할·범위에 있던 기능).
        let nextAdvertiserId = null;
        if (body.advertiserId !== undefined) {
          nextAdvertiserId = cleanText(body.advertiserId || '', 120);
          if (!nextAdvertiserId) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
          if (!canAccessAdvertiser(requester, nextAdvertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
          const adv = await pgPool.query('SELECT 1 FROM advertisers WHERE id::text = $1 AND tenant_id = $2', [nextAdvertiserId, tenantId]);
          if (!adv.rows.length) return sendJson(res, 400, { error: '광고주를 찾을 수 없습니다.' });
          if ((existing.rows[0].advertiser_ids || [])[0] === nextAdvertiserId) nextAdvertiserId = null;
        }
        const sets = []; const params = [];
        if (body.status && ['active', 'disabled'].includes(body.status)) {
          params.push(body.status); sets.push(`status = $${params.length}`);
          if (body.status === 'disabled') sets.push('session_revoked_at = now()');
        }
        if (body.resetPassword) {
          const newPassword = String(body.resetPassword);
          if (newPassword.length < 8) return sendJson(res, 400, { error: '새 비밀번호는 8자 이상이어야 합니다.' });
          params.push(hashUserPassword(newPassword)); sets.push(`password_hash = $${params.length}`);
          sets.push('session_revoked_at = now()');
        }
        if (!sets.length && !nextAdvertiserId) {
          if (body.advertiserId !== undefined) return sendJson(res, 200, { ok: true });
          return sendJson(res, 400, { error: '변경할 내용이 없습니다.' });
        }
        if (sets.length) {
          params.push(accountId, tenantId);
          await pgPool.query(`UPDATE app_users SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length - 1} AND tenant_id = $${params.length}`, params);
          if (body.resetPassword) await removeKakaoLoginLink(tenantId, accountId);
        }
        if (nextAdvertiserId) {
          await pgPool.query('UPDATE app_memberships SET advertiser_ids = $1::uuid[], updated_at = now() WHERE user_id = $2', [[nextAdvertiserId], accountId]);
          await logScopeChange({ targetUserId: accountId, targetName: existing.rows[0].name, before: existing.rows[0].advertiser_ids ?? [], after: [nextAdvertiserId], requester });
        }
        const accountLog = { advertiserId: String((existing.rows[0].advertiser_ids || [])[0] || ''), email: existing.rows[0].email, targetUserId: accountId, actorId: requester.id, actorName: actorNameOf(requester) };
        if (body.status === 'disabled' || body.status === 'active') await addLog({ action: body.status === 'disabled' ? 'advertiser_account_disabled' : 'advertiser_account_enabled', ...accountLog });
        if (body.resetPassword) await addLog({ action: 'advertiser_account_password_reset', ...accountLog });
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'DELETE' && advertiserAccountMatch) {
        if (denyUnlessPermitted(res, requester, 'advertisers.manage')) return true;
        const accountId = advertiserAccountMatch[1];
        const existing = await pgPool.query(
          `SELECT u.email, m.advertiser_ids FROM app_users u JOIN app_memberships m ON m.user_id=u.id WHERE u.id=$1 AND u.tenant_id=$2 AND u.is_advertiser_account=true`,
          [accountId, tenantId]
        );
        if (!existing.rows[0]) return sendJson(res, 404, { error: '계정을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(requester, (existing.rows[0].advertiser_ids || [])[0])) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        await pgPool.query('DELETE FROM app_users WHERE id=$1 AND tenant_id=$2', [accountId, tenantId]);
        await addLog({ action: 'advertiser_account_deleted', advertiserId: String((existing.rows[0].advertiser_ids || [])[0] || ''), email: existing.rows[0].email, actorId: requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, { ok: true });
      }

    }


    // ── 권한 묶음(역할) 관리 (설정 > 권한 묶음 / 기능별 이용 권한) ────────────
    if (pathname.startsWith('/api/roles')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      await ensureDefaultRoles(tenantId);
      const detailMatch = pathname.match(/^\/api\/roles\/([^/]+)$/);

      if (req.method === 'GET' && pathname === '/api/roles') {
        // 역할 "목록"은 사용자 편집 화면(역할 선택 드롭다운)에서도 필요해서, 팀원 관리 권한이
        // 있으면 조회는 허용합니다. 실제 수정은 admin.roles.manage로 별도 검사합니다.
        if (denyUnlessPermitted(res, requester, 'admin.users.manage')) return true;
        const rows = await pgPool.query('SELECT * FROM app_roles WHERE tenant_id = $1 ORDER BY is_system DESC, created_at ASC', [tenantId]);
        return sendJson(res, 200, { items: rows.rows });
      }

      if (req.method === 'POST' && pathname === '/api/roles') {
        if (denyUnlessPermitted(res, requester, 'admin.roles.manage')) return true;
        const body = await readJson(req);
        const name = cleanText(body.name || '', 100);
        if (!name) return sendJson(res, 400, { error: '역할명을 입력하세요.' });
        const insert = await pgPool.query(
          'INSERT INTO app_roles (tenant_id, name, description, scope, permission_keys) VALUES ($1,$2,$3,$4,$5) RETURNING *',
          [tenantId, name, cleanText(body.description || '사용자 정의 역할', 300), body.scope || 'internal', body.permissionKeys || []]
        );
        return sendJson(res, 201, insert.rows[0]);
      }

      if (req.method === 'PATCH' && detailMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.roles.manage')) return true;
        // '관리자' 시스템 역할은 실수로 스스로 잠기는 것을 막기 위해 권한 목록 수정을 막습니다
        // (기존 프론트 시안의 안전장치를 서버에서도 동일하게 강제합니다).
        const current = await pgPool.query('SELECT is_system, name FROM app_roles WHERE id = $1 AND tenant_id = $2', [detailMatch[1], tenantId]);
        if (!current.rows.length) return sendJson(res, 404, { error: '역할을 찾을 수 없습니다.' });
        const body = await readJson(req);
        if (current.rows[0].is_system && current.rows[0].name === '관리자' && body.permissionKeys !== undefined) {
          return sendJson(res, 400, { error: "'관리자' 역할의 권한은 안전을 위해 수정할 수 없습니다." });
        }
        const sets = []; const params = [detailMatch[1], tenantId];
        const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (body.name !== undefined) set('name', cleanText(body.name, 100));
        if (body.description !== undefined) set('description', cleanText(body.description, 300));
        if (body.permissionKeys !== undefined) set('permission_keys', body.permissionKeys);
        if (!sets.length) return sendJson(res, 400, { error: '변경할 값이 없습니다.' });
        const upd = await pgPool.query(`UPDATE app_roles SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND tenant_id = $2 RETURNING *`, params);
        return sendJson(res, 200, upd.rows[0]);
      }

      if (req.method === 'DELETE' && detailMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.roles.manage')) return true;
        await pgPool.query('DELETE FROM app_roles WHERE id = $1 AND tenant_id = $2 AND is_system = false', [detailMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ── 전체 구독 목록 (관리자 대시보드/광고주 현황용) ─────────────────────
    if (req.method === 'GET' && pathname === '/api/subscriptions') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const clauses = ['tenant_id = $1']; const params = [tenantId];
      if (!requester.isOwner && requester.advertiserIds) {
        params.push(requester.advertiserIds); clauses.push(`advertiser_id = ANY($${params.length}::uuid[])`);
      }
      const rows = await pgPool.query(`SELECT * FROM advertiser_subscriptions WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`, params);
      return sendJson(res, 200, { items: rows.rows });
    }

    // ── 구독 상품 관리 (관리자) ────────────────────────────────────────
    if (pathname.startsWith('/api/subscription-plans')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const detailMatch = pathname.match(/^\/api\/subscription-plans\/([^/]+)$/);

      // 광고주 계정의 '구독·플랜' 화면: 판매중 상품을 광고주에게 보여줄 값만 담아 돌려줍니다.
      if (req.method === 'GET' && pathname === '/api/subscription-plans/available') {
        const rows = await pgPool.query(`SELECT * FROM subscription_plans WHERE tenant_id = $1 AND status = 'active' ORDER BY monthly_price ASC NULLS LAST, created_at ASC`, [tenantId]);
        return sendJson(res, 200, { items: rows.rows.map(publicPlan).filter(Boolean) });
      }
      if (req.method === 'GET' && pathname === '/api/subscription-plans') {
        // 상품을 관리하는 직원만 설계안·보관 상품까지 봅니다. 광고주 계정 등은 판매중 상품만.
        const manager = hasPermission(requester, 'admin.plans.manage');
        const rows = await pgPool.query(`SELECT * FROM subscription_plans WHERE tenant_id = $1${manager ? '' : " AND status = 'active'"} ORDER BY created_at DESC`, [tenantId]);
        return sendJson(res, 200, { items: rows.rows });
      }
      if (req.method === 'POST' && pathname === '/api/subscription-plans') {
        if (denyUnlessPermitted(res, requester, 'admin.plans.manage')) return true;
        const body = await readJson(req);
        const name = cleanText(body.name || '', 100);
        if (!name) return sendJson(res, 400, { error: '상품명을 입력하세요.' });
        const insert = await pgPool.query(
          `INSERT INTO subscription_plans (tenant_id, name, description, monthly_price, vat_included, status, entitlements)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [tenantId, name, body.description || null, body.monthlyPrice ?? null, body.vatIncluded ?? true, body.status || 'draft', JSON.stringify(body.entitlements || [])]
        );
        return sendJson(res, 201, insert.rows[0]);
      }
      if (req.method === 'PATCH' && detailMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.plans.manage')) return true;
        const body = await readJson(req);
        const sets = []; const params = [detailMatch[1], tenantId];
        const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (body.name !== undefined) set('name', cleanText(body.name, 100));
        if (body.description !== undefined) set('description', body.description);
        if (body.monthlyPrice !== undefined) set('monthly_price', body.monthlyPrice);
        if (body.status !== undefined) set('status', body.status);
        if (body.entitlements !== undefined) set('entitlements', JSON.stringify(body.entitlements));
        if (!sets.length) return sendJson(res, 400, { error: '변경할 값이 없습니다.' });
        const upd = await pgPool.query(`UPDATE subscription_plans SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND tenant_id = $2 RETURNING *`, params);
        if (!upd.rows.length) return sendJson(res, 404, { error: '상품을 찾을 수 없습니다.' });
        return sendJson(res, 200, upd.rows[0]);
      }
      if (req.method === 'DELETE' && detailMatch) {
        if (denyUnlessPermitted(res, requester, 'admin.plans.manage')) return true;
        await pgPool.query('DELETE FROM subscription_plans WHERE id = $1 AND tenant_id = $2', [detailMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ── 광고주 구독 신청 (결제 미연동: 광고주가 신청 → 직원이 계약·구독에서 승인) ─────────
    const subReqAdvMatch = pathname.match(/^\/api\/advertisers\/([^/]+)\/subscription-requests$/);
    const subReqActMatch = pathname.match(/^\/api\/subscription-requests\/([^/]+)\/(cancel|approve|reject)$/);
    if (subReqAdvMatch || subReqActMatch || pathname === '/api/subscription-requests') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (requester.status && requester.status !== 'active') return sendJson(res, 403, { error: '비활성 계정입니다.' });
      await ensureSubscriptionRequestsTable();
      const tenantId = await getCurrentTenantId();
      const actor = String(requester.name || requester.email || '').slice(0, 100) || null;

      // 직원용: 대기 중(또는 전체) 신청 목록 - 계약·구독 화면과 메뉴 알림 숫자
      if (req.method === 'GET' && pathname === '/api/subscription-requests') {
        if (denyUnlessPermitted(res, requester, 'admin.plans.manage')) return true;
        const status = new URL(req.url, 'http://x').searchParams.get('status') === 'all' ? null : 'pending';
        const clauses = ['tenant_id = $1']; const params = [tenantId];
        if (status) { params.push(status); clauses.push(`status = $${params.length}`); }
        if (!requester.isOwner && Array.isArray(requester.advertiserIds)) {
          params.push(requester.advertiserIds.map(String)); clauses.push(`advertiser_id::text = ANY($${params.length}::text[])`);
        } else if (!requester.isOwner && requester.isAdvertiserAccount) {
          return sendJson(res, 200, { items: [] });
        }
        const rows = await pgPool.query(`SELECT * FROM subscription_requests WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`, params);
        return sendJson(res, 200, { items: rows.rows.map(requestView) });
      }

      if (subReqAdvMatch) {
        const advertiserId = decodeURIComponent(subReqAdvMatch[1]);
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        if (req.method === 'GET') {
          const rows = await pgPool.query('SELECT * FROM subscription_requests WHERE tenant_id = $1 AND advertiser_id::text = $2 ORDER BY created_at DESC LIMIT 20', [tenantId, advertiserId]);
          return sendJson(res, 200, { items: rows.rows.map(requestView) });
        }
        if (req.method === 'POST') {
          const body = await readJson(req);
          const planId = typeof body.planId === 'string' ? body.planId : '';
          if (!/^[0-9a-f-]{36}$/i.test(planId)) return sendJson(res, 400, { error: '신청할 상품을 골라 주세요.' });
          const plan = await pgPool.query('SELECT * FROM subscription_plans WHERE id = $1 AND tenant_id = $2', [planId, tenantId]);
          const pub = publicPlan(plan.rows[0]);
          if (!pub) return sendJson(res, 404, { error: '지금 신청할 수 있는 상품이 아니에요.' });
          const current = await ensureAdvertiserSubscription(tenantId, advertiserId);
          if (current.plan_id && String(current.plan_id) === pub.id && current.status !== 'cancelled' && current.status !== 'paused') {
            return sendJson(res, 400, { error: '이미 이 상품을 쓰고 있어요.' });
          }
          try {
            const ins = await pgPool.query(
              `INSERT INTO subscription_requests (tenant_id, advertiser_id, plan_id, plan_name, monthly_price, status, note, requested_by, requested_by_name)
               VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8) RETURNING *`,
              [tenantId, advertiserId, pub.id, pub.name, pub.monthlyPrice, cleanRequestNote(body.note), String(requester.id || ''), actor]
            );
            await addLog({ action: SUBSCRIPTION_REQUEST_ACTION, event: 'requested', advertiserId, planName: pub.name, actor, at: new Date().toISOString() });
            return sendJson(res, 201, requestView(ins.rows[0]));
          } catch (error) {
            if (error?.code === '23505') return sendJson(res, 409, { error: '이미 처리를 기다리는 신청이 있어요. 기존 신청을 취소한 뒤 다시 신청해 주세요.' });
            throw error;
          }
        }
        return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
      }

      if (subReqActMatch && req.method === 'POST') {
        const [, requestId, action] = subReqActMatch;
        if (!/^[0-9a-f-]{36}$/i.test(requestId)) return sendJson(res, 404, { error: '신청을 찾을 수 없어요.' });
        const found = await pgPool.query('SELECT * FROM subscription_requests WHERE id = $1 AND tenant_id = $2', [requestId, tenantId]);
        const request = found.rows[0];
        // 다른 광고주의 신청은 있는지조차 알려주지 않습니다.
        if (!request || !canAccessAdvertiser(requester, String(request.advertiser_id))) return sendJson(res, 404, { error: '신청을 찾을 수 없어요.' });
        const body = await readJson(req).catch(() => ({}));
        if (action === 'cancel') {
          if (request.status !== 'pending') return sendJson(res, 400, { error: '이미 처리된 신청이에요.' });
          const upd = await pgPool.query(`UPDATE subscription_requests SET status='cancelled', decided_by=$3, decided_by_name=$4, decided_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2 AND status='pending' RETURNING *`, [requestId, tenantId, String(requester.id || ''), actor]);
          if (!upd.rows.length) return sendJson(res, 400, { error: '이미 처리된 신청이에요.' });
          await addLog({ action: SUBSCRIPTION_REQUEST_ACTION, event: 'cancelled', advertiserId: String(request.advertiser_id), planName: request.plan_name, actor, at: new Date().toISOString() });
          return sendJson(res, 200, requestView(upd.rows[0]));
        }
        if (denyUnlessPermitted(res, requester, 'admin.plans.manage')) return true;
        const plan = request.plan_id ? (await pgPool.query('SELECT * FROM subscription_plans WHERE id = $1 AND tenant_id = $2', [request.plan_id, tenantId])).rows[0] : null;
        const problem = decisionError(request, action, plan);
        if (problem) return sendJson(res, 400, { error: problem });
        const decisionNote = cleanRequestNote(body.note);
        const upd = await pgPool.query(
          `UPDATE subscription_requests SET status=$3, decided_by=$4, decided_by_name=$5, decision_note=$6, decided_at=now(), updated_at=now() WHERE id=$1 AND tenant_id=$2 AND status='pending' RETURNING *`,
          [requestId, tenantId, action === 'approve' ? 'approved' : 'rejected', String(requester.id || ''), actor, decisionNote]
        );
        if (!upd.rows.length) return sendJson(res, 400, { error: '이미 처리된 신청이에요.' });
        let subscription = null;
        if (action === 'approve') subscription = await applyPlanToAdvertiser(tenantId, String(request.advertiser_id), plan, { activate: true });
        await addLog({ action: SUBSCRIPTION_REQUEST_ACTION, event: action === 'approve' ? 'approved' : 'rejected', advertiserId: String(request.advertiser_id), planName: request.plan_name, actor, at: new Date().toISOString() });
        return sendJson(res, 200, { request: requestView(upd.rows[0]), subscription });
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }

    // ── 광고주별 구독 조회/적용 ────────────────────────────────────────
    const subMatch = pathname.match(/^\/api\/advertisers\/([^/]+)\/subscription$/);
    if (subMatch) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const advertiserId = decodeURIComponent(subMatch[1]);
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
      const tenantId = await getCurrentTenantId();

      if (req.method === 'GET') {
        return sendJson(res, 200, await ensureAdvertiserSubscription(tenantId, advertiserId));
      }
      if (req.method === 'PATCH') {
        if (denyUnlessPermitted(res, requester, 'admin.plans.manage')) return true;
        const body = await readJson(req);
        const beforeSub = await ensureAdvertiserSubscription(tenantId, advertiserId);
        const logSubscriptionChange = async (afterSub) => {
          const changes = subscriptionChanges(beforeSub, afterSub);
          if (changes.length) await addLog({ action: 'advertiser_subscription_changed', advertiserId: String(advertiserId), changes, actorId: requester.id, actorName: actorNameOf(requester) });
        };
        if (body.planId) {
          const plan = await pgPool.query('SELECT * FROM subscription_plans WHERE id = $1 AND tenant_id = $2', [body.planId, tenantId]);
          if (!plan.rows.length) return sendJson(res, 404, { error: '구독 상품을 찾을 수 없습니다.' });
          const applied = await applyPlanToAdvertiser(tenantId, advertiserId, plan.rows[0]);
          await logSubscriptionChange(applied);
          return sendJson(res, 200, applied);
        }
        const sets = []; const params = [advertiserId, tenantId];
        const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (body.status !== undefined) set('status', body.status);
        if (body.note !== undefined) set('note', body.note);
        if (body.renewsAt !== undefined) set('renews_at', body.renewsAt);
        if (body.entitlements !== undefined) {
          // 관리자가 상품 없이 개별 항목(블로그 사용 여부, 월 한도 등)을 직접 조정하는 경우 -
          // 기존 entitlements에 부분 병합합니다(상품 적용과 달리 완전 교체가 아님).
          const current = await pgPool.query('SELECT entitlements FROM advertiser_subscriptions WHERE advertiser_id = $1 AND tenant_id = $2', [advertiserId, tenantId]);
          const merged = { ...(current.rows[0]?.entitlements || {}), ...body.entitlements };
          set('entitlements', JSON.stringify(merged));
        }
        if (!sets.length) return sendJson(res, 400, { error: '변경할 값이 없습니다.' });
        const upd = await pgPool.query(`UPDATE advertiser_subscriptions SET ${sets.join(', ')}, updated_at = now() WHERE advertiser_id = $1 AND tenant_id = $2 RETURNING *`, params);
        await logSubscriptionChange(upd.rows[0]);
        return sendJson(res, 200, upd.rows[0]);
      }
    }

    // ── 사용량 기록/조회 (구독 한도 집계의 유일한 원본) ───────────────────
    // ── AI 자동화 - 서버 저장, 팀 전체 공유. 실제 예약 실행은 scheduleAutomationRules()가
    // 담당합니다(이 블록은 규칙 등록·조회·수동 실행·이력 조회만 담당). ────────────────
    // ── 광고 운영 > AI 추천·조치 ─────────────────────────────────────────
    // 계정 전체 OFF 추천(DB 성과만 읽음), 확인한 대상 끄기, 처리 기록.
    // 좌측 메뉴의 유료(자동화) 메뉴 잠금 여부 - 내 계정 기준
    if (req.method === 'GET' && pathname === '/api/me/automation-plan') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const status = await automationPlanStatus(requester);
      // 광고주 계정: DB 데이터(메타 잠재고객) 메뉴를 열지. 유료 플랜이거나 직원이 계약·구독에서 직접 열어준 경우만.
      let leadsAllowed = true;
      if (requester.isAdvertiserAccount) {
        const own = Array.isArray(requester.advertiserIds) && requester.advertiserIds.length === 1 ? requester.advertiserIds[0] : null;
        leadsAllowed = false;
        if (own && pgPool) {
          try {
            const sub = await pgPool.query('SELECT entitlements, status FROM advertiser_subscriptions WHERE advertiser_id::text = $1', [String(own)]);
            leadsAllowed = portalLeadsAllowed(sub.rows[0]);
          } catch (error) {
            console.error('[메타 잠재고객] 구독 확인 실패:', error?.message || error);
          }
        }
      }
      const clickGuard = await clickGuardPlanStatus(requester);
      return sendJson(res, 200, { ...status, leadsAllowed, clickGuardAllowed: clickGuard.allowed, message: status.allowed ? null : AUTOMATION_PLAN_REQUIRED });
    }
    // ── 플러스 서비스 > 백링크 자동화 (회사 직원 전용) ─────────────────────
    if (pathname.startsWith('/api/backlinks/') && await handleBacklinkApi(req, res, pathname)) return;
    // ── 플러스 서비스 > 렌트카 디비 (회사 직원 전용) ───────────────────────
    if (pathname.startsWith('/api/rentcar/') && await handleRentcarApi(req, res, pathname)) return;
    // ── 광고 운영 > 부정클릭차단 ────────────────────────────────────────
    // 광고주별 추적 스크립트 키·설정, 의심 클릭 현황, 차단 내역, 지금 확인, 직접 차단·해제.
    if (pathname === '/api/click-guard' || pathname.startsWith('/api/click-guard/')) {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const plan = await clickGuardPlanStatus(requester);
      if (!plan.allowed) return sendJson(res, 402, { error: CLICK_GUARD_PLAN_REQUIRED, code: 'clickguard_plan_required' });
      const tenantId = await getCurrentTenantId();
      const q = new URL(req.url, 'http://x').searchParams;
      const body = req.method === 'GET' ? {} : await readJson(req);
      const advertiserId = cleanText(q.get('advertiserId') || body.advertiserId || '', 120);
      if (!advertiserId) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
      if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
      const adv = await pgPool.query('SELECT 1 FROM advertisers WHERE id::text=$1 AND tenant_id=$2', [advertiserId, tenantId]);
      if (!adv.rows.length) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      // 광고주 계정은 자기 광고주의 설정을 바꿀 수 있고, 내부 직원은 캠페인 편집 권한이 있어야 바꿉니다.
      const canManage = requester.isAdvertiserAccount || hasPermission(requester, 'campaign.edit');

      if (req.method === 'GET' && pathname === '/api/click-guard') {
        const overview = await loadClickGuardOverview(tenantId, advertiserId);
        return sendJson(res, 200, { ...overview, canManage });
      }
      if (!canManage) return sendJson(res, 403, { error: '이 작업을 수행할 권한이 없습니다.' });
      const site = await ensureClickGuardSite(tenantId, advertiserId);

      if (req.method === 'PUT' && pathname === '/api/click-guard/settings') {
        const next = normalizeClickGuardSettings(body.settings || body, siteSettingsFromRow(site));
        const upd = await pgPool.query(
          `UPDATE click_guard_sites SET enabled=$2, auto_block=$3, block_naver=$4, block_google=$5, threshold_clicks=$6, window_hours=$7,
             block_days=$8, retention_days=$9, whitelist_ips=$10, updated_at=now() WHERE id=$1 RETURNING *`,
          [site.id, next.enabled, next.autoBlock, next.blockNaver, next.blockGoogle, next.thresholdClicks, next.windowHours, next.blockDays, next.retentionDays, next.whitelistIps]
        );
        clickGuardSiteCache.delete(site.site_key);
        return sendJson(res, 200, { settings: siteSettingsFromRow(upd.rows[0]) });
      }
      if (req.method === 'POST' && pathname === '/api/click-guard/run') {
        const result = await runClickGuardForSite(site);
        return sendJson(res, 200, { result });
      }
      if (req.method === 'POST' && pathname === '/api/click-guard/blocks') {
        const ip = normalizeIp(body.ip);
        if (!ip || isPrivateOrLocalIp(ip)) return sendJson(res, 400, { error: '차단할 공인 IP 주소를 정확히 입력해 주세요.' });
        if (siteSettingsFromRow(site).whitelistIps.includes(ip)) return sendJson(res, 400, { error: '차단하지 않을 IP(예외 목록)에 있는 주소예요.' });
        const count = await pgPool.query(`SELECT COUNT(*)::int AS n FROM click_guard_clicks WHERE advertiser_id=$1 AND ip=$2`, [advertiserId, ip]);
        const summary = await clickGuardBlockIps(site, [{ ip, clicks: count.rows[0]?.n || 0, reason: `직접 차단 (${requester.name || requester.email || '담당자'})` }], 'manual');
        return sendJson(res, 200, { summary });
      }
      const releaseMatch = pathname.match(/^\/api\/click-guard\/blocks\/([0-9a-f-]{36})\/release$/i);
      if (req.method === 'POST' && releaseMatch) {
        const row = await pgPool.query(`SELECT * FROM click_guard_blocks WHERE id=$1 AND advertiser_id=$2 AND tenant_id=$3`, [releaseMatch[1], advertiserId, tenantId]);
        if (!row.rows.length) return sendJson(res, 404, { error: '차단 기록을 찾을 수 없습니다.' });
        if (row.rows[0].status !== 'active') return sendJson(res, 200, { errors: [] });
        const errors = await clickGuardReleaseBlock(row.rows[0]);
        return sendJson(res, 200, { errors });
      }
      return sendJson(res, 404, { error: '없는 주소입니다.' });
    }
    // 홈 화면 네이버 비즈머니 잔액(무료, 2026-12-17): 유료 플랜과 상관없이 볼 수 있는 광고주의 마지막 확인 잔액만 돌려줍니다.
    // 잔액 확인 자체는 서버가 30분마다 돌고, 여기서는 저장된 값만 읽습니다(네이버 API를 부르지 않음).
    if (req.method === 'GET' && pathname === '/api/naver-bizmoney') {
      if (!pgPool) return sendJson(res, 200, { items: [] });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const scope = aiActionAdvertiserScope(requester);
      const clauses = ['s.tenant_id=$1']; const params = [tenantId];
      if (scope !== null) { params.push(scope); clauses.push(`s.advertiser_id::text = ANY($${params.length}::text[])`); }
      try {
        const rows = await pgPool.query(
          // 연결을 끊거나 다른 고객 ID로 바꾼 광고주의 예전 계정 값은 보이지 않게, 지금 연결된 계정만 돌려줍니다(구글 잔여예산과 같은 방식).
          `SELECT s.advertiser_id::text AS advertiser_id, a.name AS advertiser_name, s.account_id, s.balance, s.budget_lock, s.exhausted, s.exhausted_since, s.checked_at, s.last_error
             FROM naver_bizmoney_status s
             JOIN advertisers a ON a.id = s.advertiser_id
             JOIN media_accounts m ON m.advertiser_id = s.advertiser_id AND m.channel = 'naver' AND m.status = 'connected' AND m.account_id = s.account_id
            WHERE ${clauses.join(' AND ')} ORDER BY s.exhausted DESC, a.name`, params);
        return sendJson(res, 200, { items: rows.rows.map(r => ({ ...r, last_error: r.last_error ? '확인 실패' : null })) });
      } catch (error) {
        // 표가 아직 없으면(첫 확인 전) 빈 목록으로 둡니다.
        if (error?.code === '42P01') return sendJson(res, 200, { items: [] });
        throw error;
      }
    }
    // 홈 화면 구글 잔여예산(2026-12-22): 네이버 비즈머니와 같은 범위로, 서버가 30분마다 저장해 둔 값만 읽습니다.
    if (req.method === 'GET' && pathname === '/api/google-budget') {
      if (!pgPool) return sendJson(res, 200, { items: [] });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const scope = aiActionAdvertiserScope(requester);
      const clauses = ['s.tenant_id=$1']; const params = [tenantId];
      if (scope !== null) { params.push(scope); clauses.push(`s.advertiser_id::text = ANY($${params.length}::text[])`); }
      try {
        // 연결을 끊거나 다른 계정으로 바꾼 광고주의 예전 값은 보이지 않게 지금 연결된 계정만 돌려줍니다.
        const rows = await pgPool.query(
          `SELECT s.advertiser_id::text AS advertiser_id, a.name AS advertiser_name, s.account_id, s.state, s.currency,
                  s.limit_amount, s.used_amount, s.remaining_amount, s.checked_at, s.last_error
             FROM google_budget_status s
             JOIN advertisers a ON a.id = s.advertiser_id
             JOIN media_accounts m ON m.advertiser_id = s.advertiser_id AND m.channel = 'google' AND m.status = 'connected' AND m.account_id = s.account_id
            WHERE ${clauses.join(' AND ')} ORDER BY a.name`, params);
        return sendJson(res, 200, { items: rows.rows.map(r => ({ ...r, last_error: r.last_error ? '확인 실패' : null })) });
      } catch (error) {
        if (error?.code === '42P01') return sendJson(res, 200, { items: [] });
        throw error;
      }
    }
    if (pathname.startsWith('/api/ai-actions/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (await denyUnlessAutomationPlan(res, requester)) return true;
      const tenantId = await getCurrentTenantId();
      const scope = aiActionAdvertiserScope(requester);

      if (req.method === 'POST' && pathname === '/api/ai-actions/recommendations') {
        const body = await readJson(req);
        let advertiserIds = scope;
        const only = cleanText(body.advertiserId || '', 120);
        if (only) {
          if (!canAccessAdvertiser(requester, only)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
          advertiserIds = [only];
        }
        try {
          const result = await loadAiActionRecommendations({ tenantId, advertiserIds, thresholds: body.thresholds });
          return sendJson(res, 200, { ...result, items: result.items.slice(0, 500), total: result.items.length });
        } catch (error) {
          console.error('[AI 추천·조치] 추천 계산 실패:', error?.message || error);
          return sendJson(res, 500, { error: '추천을 계산하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/ai-actions/off') {
        if (denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
        if (requester.status && requester.status !== 'active') return sendJson(res, 403, { error: '비활성 계정은 광고를 끌 수 없습니다.' });
        const body = await readJson(req);
        const raw = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
        if (!raw.length) return sendJson(res, 400, { error: '끌 대상을 골라 주세요.' });
        const actor = requester.name || requester.email || null;
        const results = [];
        for (const r of raw) {
          const item = {
            unit: ['campaign', 'adset', 'creative'].includes(r?.unit) ? r.unit : '',
            id: cleanText(r?.id || '', 120), channel: cleanText(r?.channel || '', 20), name: cleanText(r?.name || '', 300),
            campaignName: cleanText(r?.campaignName || '', 300), signals: Array.isArray(r?.signals) ? r.signals.slice(0, 6).map(sg => ({ label: cleanText(sg?.label || '', 40) })) : [],
            metrics: { spend: Number(r?.metrics?.spend) || 0 },
          };
          let advertiserId = cleanText(r?.advertiserId || '', 120);
          if (!item.unit || !item.id || !item.channel || !advertiserId) { results.push({ id: item.id, ok: false, error: '대상 정보가 부족합니다.' }); continue; }
          advertiserId = await resolveCampaignAdvertiserId(requester, advertiserId, item.channel);
          if (!advertiserId) { results.push({ id: item.id, ok: false, error: CAMPAIGN_ACCESS_DENIED }); continue; }
          item.advertiserId = advertiserId;
          try {
            await turnOffAiActionTarget({ tenantId, item, trigger: 'manual', actor, logMeta: requesterLogMeta(requester, { via: 'ai' }) });
            await recordAiActionRun({ tenantId, item, status: 'success', actor });
            results.push({ id: item.id, unit: item.unit, ok: true });
          } catch (error) {
            const message = error?.message || '끄지 못했습니다.';
            await recordAiActionRun({ tenantId, item, status: 'failed', error: message, actor });
            results.push({ id: item.id, unit: item.unit, ok: false, error: message });
          }
        }
        return sendJson(res, 200, { results, okCount: results.filter(r => r.ok).length });
      }

      if (req.method === 'GET' && pathname === '/api/ai-actions/history') {
        const clauses = [`tenant_id=$1`, `(rule_type = $2 OR rule_type = 'performance' OR rule_type = $3)`]; const params = [tenantId, AI_ACTION_RUN_TYPE, NAVER_BIZMONEY_RUN_TYPE];
        if (scope !== null) { params.push(scope); clauses.push(`advertiser_id::text = ANY($${params.length}::text[])`); }
        const rows = await pgPool.query(`SELECT * FROM automation_runs WHERE ${clauses.join(' AND ')} ORDER BY started_at DESC LIMIT 200`, params);
        return sendJson(res, 200, { items: rows.rows });
      }
      // ── 네이버 순위 입찰(제안만): 키워드별 목표 순위·최대 입찰가 설정과 제안 입찰가 계산.
      // 이 단계에서는 네이버 입찰가를 바꾸지 않습니다(읽기·예상가 조회만).
      if (pathname === '/api/ai-actions/naver-bids' || pathname.startsWith('/api/ai-actions/naver-bids/')) {
        const q = new URL(req.url, 'http://x').searchParams;
        const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readJson(req);
        const advertiserId = cleanText(q.get('advertiserId') || body.advertiserId || '', 120);
        if (!advertiserId) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });

        if (req.method === 'GET' && pathname === '/api/ai-actions/naver-bids') {
          const since = addDays(kstYesterdayDate(), -13);
          const [keywords, targets] = await Promise.all([
            pgQueryWithRetry(NAVER_BID_KEYWORDS_SQL, [tenantId, advertiserId, since]),
            pgPool.query(`SELECT * FROM naver_bid_targets WHERE tenant_id=$1 AND advertiser_id=$2 ORDER BY updated_at DESC`, [tenantId, advertiserId]),
          ]);
          return sendJson(res, 200, { since, keywords: keywords.rows, targets: targets.rows });
        }
        if (req.method === 'PUT' && pathname === '/api/ai-actions/naver-bids/targets') {
          if (denyUnlessPermitted(res, requester, 'automation.manage')) return true;
          const t = normalizeBidTarget(body);
          if (t.error) return sendJson(res, 400, { error: t.error });
          const count = await pgPool.query(`SELECT count(*)::int AS n FROM naver_bid_targets WHERE tenant_id=$1 AND advertiser_id=$2`, [tenantId, advertiserId]);
          const exists = await pgPool.query(`SELECT 1 FROM naver_bid_targets WHERE advertiser_id=$1 AND keyword_id=$2 AND device=$3`, [advertiserId, t.keywordId, t.device]);
          if (!exists.rows.length && count.rows[0].n >= MAX_TARGETS_PER_ADVERTISER) return sendJson(res, 400, { error: `광고주마다 키워드 ${MAX_TARGETS_PER_ADVERTISER}개까지 설정할 수 있어요.` });
          const saved = await pgPool.query(
            `INSERT INTO naver_bid_targets (tenant_id, advertiser_id, keyword_id, keyword, adgroup_id, adgroup_name, campaign_name, device, target_rank, max_bid, max_change_pct, max_change_won, enabled, updated_by, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())
             ON CONFLICT (advertiser_id, keyword_id, device) DO UPDATE SET keyword=EXCLUDED.keyword, adgroup_id=EXCLUDED.adgroup_id, adgroup_name=EXCLUDED.adgroup_name,
               campaign_name=EXCLUDED.campaign_name, target_rank=EXCLUDED.target_rank, max_bid=EXCLUDED.max_bid, max_change_pct=EXCLUDED.max_change_pct, max_change_won=EXCLUDED.max_change_won,
               enabled=EXCLUDED.enabled, updated_by=EXCLUDED.updated_by, updated_at=now()
             RETURNING *`,
            [tenantId, advertiserId, t.keywordId, t.keyword, t.adgroupId, t.adgroupName, t.campaignName, t.device, t.targetRank, t.maxBid, t.maxChangePct, t.maxChangeWon, t.enabled, requester.name || requester.email || null]
          );
          return sendJson(res, 200, saved.rows[0]);
        }
        if (req.method === 'DELETE' && pathname === '/api/ai-actions/naver-bids/targets') {
          if (denyUnlessPermitted(res, requester, 'automation.manage')) return true;
          const keywordId = cleanText(q.get('keywordId') || '', 120);
          const device = String(q.get('device') || '').toUpperCase() === 'MOBILE' ? 'MOBILE' : 'PC';
          await pgPool.query(`DELETE FROM naver_bid_targets WHERE tenant_id=$1 AND advertiser_id=$2 AND keyword_id=$3 AND device=$4`, [tenantId, advertiserId, keywordId, device]);
          return sendJson(res, 200, { ok: true });
        }
        if (req.method === 'GET' && pathname === '/api/ai-actions/naver-bids/ranks') {
          try {
            const result = await loadNaverOfficialRanks({ tenantId, advertiserId, refresh: q.get('refresh') === '1' });
            return sendJson(res, 200, result);
          } catch (error) {
            console.error('[네이버 순위 입찰] 공식 평균 순위 조회 실패:', error?.message || error);
            return sendJson(res, error?.status || 502, { error: error?.message || '네이버 평균 순위를 불러오지 못했어요.' });
          }
        }
        if (req.method === 'POST' && pathname === '/api/ai-actions/naver-bids/suggestions') {
          try {
            const result = await loadNaverBidSuggestions({ tenantId, advertiserId });
            return sendJson(res, 200, result);
          } catch (error) {
            console.error('[네이버 순위 입찰] 제안 계산 실패:', error?.message || error);
            return sendJson(res, error?.status || 502, { error: error?.message || '제안을 계산하지 못했어요.' });
          }
        }
        return sendJson(res, 404, { error: '알 수 없는 요청입니다.' });
      }
      // 네이버 비즈머니: 계정별 마지막 확인 잔액(0원이 되면 처리 기록에 남습니다)
      if (req.method === 'GET' && pathname === '/api/ai-actions/naver-bizmoney') {
        const clauses = ['s.tenant_id=$1']; const params = [tenantId];
        if (scope !== null) { params.push(scope); clauses.push(`s.advertiser_id::text = ANY($${params.length}::text[])`); }
        const rows = await pgPool.query(
          `SELECT s.advertiser_id::text AS advertiser_id, a.name AS advertiser_name, s.account_id, s.balance, s.budget_lock, s.exhausted, s.exhausted_since, s.checked_at, s.last_error
             FROM naver_bizmoney_status s
             JOIN advertisers a ON a.id = s.advertiser_id
             JOIN media_accounts m ON m.advertiser_id = s.advertiser_id AND m.channel = 'naver' AND m.status = 'connected' AND m.account_id = s.account_id
            WHERE ${clauses.join(' AND ')} ORDER BY s.exhausted DESC, a.name`, params);
        return sendJson(res, 200, { items: rows.rows });
      }
      // 지금 바로 확인(전체 광고주를 보는 계정만). 정기 확인은 30분마다 자동으로 돕니다.
      if (req.method === 'POST' && pathname === '/api/ai-actions/naver-bizmoney/check') {
        if (scope !== null) return sendJson(res, 403, { error: '전체 광고주를 볼 수 있는 계정만 지금 확인할 수 있어요.' });
        const summary = await checkNaverBizmoneyForAllAccounts('manual');
        return sendJson(res, 200, summary);
      }
      return sendJson(res, 404, { error: '알 수 없는 요청입니다.' });
    }

    if (pathname.startsWith('/api/automation/')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();

      if (req.method === 'GET' && pathname === '/api/automation/rules') {
        const q = new URL(req.url, 'http://x').searchParams;
        const type = q.get('type');
        const clauses = ['tenant_id=$1']; const params = [tenantId];
        if (type) { params.push(type); clauses.push(`type=$${params.length}`); }
        { const scoped = scopedAdvertiserClause(requester, params); if (scoped) clauses.push(scoped); }
        const rows = await pgPool.query(`SELECT * FROM automation_rules WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`, params);
        return sendJson(res, 200, { items: rows.rows });
      }
      if (req.method === 'POST' && pathname === '/api/automation/rules') {
        const body = await readJson(req);
        const type = cleanText(body.type || '', 20);
        if (!['report', 'ad-copy', 'notification', 'workflow', 'campaign', 'performance'].includes(type)) return sendJson(res, 400, { error: 'type은 report, ad-copy, notification, workflow, campaign, performance 중 하나여야 합니다.' });
        // 자동화 규칙 등록은 automation.manage 권한이 필요합니다.
        if (denyUnlessPermitted(res, requester, 'automation.manage')) return true;
        // 광고주 계정은 구독에 자동화가 켜져 있어야(유료) 규칙을 만들 수 있습니다.
        if (await denyUnlessAutomationPlan(res, requester)) return true;
        let config = body.config || {};
        if (type === 'performance') config = { ...normalizePerformanceConfig(config), createdBy: { userId: requester.id || null, advertiserAccount: automationPlanScope(requester).gated } };
        else if (type === 'campaign') config = { ...config, createdBy: { userId: requester.id || null } };
        // 캠페인 ON/OFF 자동화(성과 규칙의 자동 끄기 포함)는 직접 변경과 동일한 campaign.edit 권한까지 요구합니다.
        if ((type === 'campaign' || (type === 'performance' && config.action === 'off')) && denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
        let advertiserId = cleanText(body.advertiserId || '', 120) || null;
        if (advertiserId && !canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        // 광고주 계정·담당 광고주가 정해진 팀원의 규칙은 반드시 광고주 하나에 묶습니다(전체 대상 규칙 방지).
        // 전체 광고주 대상 규칙과 그 실행 기록은 이런 계정에 보이지 않으므로, 만들 수도 없게 합니다.
        if (!advertiserId && aiActionAdvertiserScope(requester) !== null) return sendJson(res, 400, { error: '광고주를 골라 주세요.' });
        const name = cleanText(body.name || '', 200);
        if (!name) return sendJson(res, 400, { error: '규칙 이름을 입력하세요.' });
        const insert = await pgPool.query(
          `INSERT INTO automation_rules (tenant_id, type, advertiser_id, name, config, enabled) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [tenantId, type, advertiserId, name, JSON.stringify(config), body.enabled !== false]
        );
        return sendJson(res, 201, insert.rows[0]);
      }
      const ruleMatch = pathname.match(/^\/api\/automation\/rules\/([^/]+)$/);
      if (ruleMatch && req.method === 'PATCH') {
        const id = ruleMatch[1]; const body = await readJson(req);
        const cur = await pgPool.query('SELECT advertiser_id, type, config FROM automation_rules WHERE tenant_id=$1 AND id=$2', [tenantId, id]);
        if (!cur.rows.length) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        // advertiser_id가 NULL인 공용 규칙 수정도 automation.manage가 필요합니다.
        if (denyUnlessPermitted(res, requester, 'automation.manage')) return true;
        if (await denyUnlessAutomationPlan(res, requester)) return true;
        let nextConfig = body.config;
        if (cur.rows[0].type === 'performance' && nextConfig !== undefined) nextConfig = { ...normalizePerformanceConfig(nextConfig), createdBy: cur.rows[0].config?.createdBy || { userId: requester.id || null, advertiserAccount: automationPlanScope(requester).gated } };
        const offRule = cur.rows[0].type === 'performance' && ((nextConfig ?? cur.rows[0].config)?.action === 'off');
        if ((cur.rows[0].type === 'campaign' || offRule) && denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
        if (cur.rows[0].advertiser_id && !canAccessAdvertiser(requester, cur.rows[0].advertiser_id)) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        if (!cur.rows[0].advertiser_id && aiActionAdvertiserScope(requester) !== null) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        const sets = ['updated_at=now()']; const params = [];
        if (body.name !== undefined) { params.push(cleanText(body.name, 200)); sets.push(`name=$${params.length}`); }
        if (nextConfig !== undefined) { params.push(JSON.stringify(nextConfig)); sets.push(`config=$${params.length}`); }
        if (body.enabled !== undefined) { params.push(Boolean(body.enabled)); sets.push(`enabled=$${params.length}`); }
        params.push(tenantId, id);
        const updated = await pgPool.query(`UPDATE automation_rules SET ${sets.join(', ')} WHERE tenant_id=$${params.length - 1} AND id=$${params.length} RETURNING *`, params);
        return sendJson(res, 200, updated.rows[0]);
      }
      if (ruleMatch && req.method === 'DELETE') {
        const id = ruleMatch[1];
        const cur = await pgPool.query('SELECT advertiser_id, type FROM automation_rules WHERE tenant_id=$1 AND id=$2', [tenantId, id]);
        if (!cur.rows.length) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        if (denyUnlessPermitted(res, requester, 'automation.manage')) return true;
        if (cur.rows[0].type === 'campaign' && denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
        if (cur.rows[0].advertiser_id && !canAccessAdvertiser(requester, cur.rows[0].advertiser_id)) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        if (!cur.rows[0].advertiser_id && aiActionAdvertiserScope(requester) !== null) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        await pgPool.query('DELETE FROM automation_rules WHERE tenant_id=$1 AND id=$2', [tenantId, id]);
        return sendJson(res, 200, { ok: true });
      }
      const runNowMatch = pathname.match(/^\/api\/automation\/rules\/([^/]+)\/run$/);
      if (runNowMatch && req.method === 'POST') {
        const id = runNowMatch[1];
        const rule = await pgPool.query('SELECT * FROM automation_rules WHERE tenant_id=$1 AND id=$2', [tenantId, id]);
        if (!rule.rows.length) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        // 수동 실행도 등록·수정과 동일한 권한 검사를 적용합니다(자동화 우회 방지).
        if (denyUnlessPermitted(res, requester, 'automation.manage')) return true;
        if (await denyUnlessAutomationPlan(res, requester)) return true;
        if ((rule.rows[0].type === 'campaign' || (rule.rows[0].type === 'performance' && rule.rows[0].config?.action === 'off')) && denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
        if (rule.rows[0].advertiser_id && !canAccessAdvertiser(requester, rule.rows[0].advertiser_id)) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        if (!rule.rows[0].advertiser_id && aiActionAdvertiserScope(requester) !== null) return sendJson(res, 404, { error: '규칙을 찾을 수 없습니다.' });
        // 계정 정지 후에도 수동 실행이 가능한 문제를 막습니다.
        if (requester.status && requester.status !== 'active') return sendJson(res, 403, { error: '비활성 계정은 자동화를 실행할 수 없습니다.' });
        try {
          const result = await runAutomationRule(rule.rows[0], 'manual', null, requester);
          return sendJson(res, 200, result);
        } catch (error) {
          return sendJson(res, error?.status || 502, { error: error?.message || '자동화 실행에 실패했습니다.' });
        }
      }
      if (req.method === 'GET' && pathname === '/api/automation/runs') {
        const q = new URL(req.url, 'http://x').searchParams;
        const clauses = ['tenant_id=$1']; const params = [tenantId];
        if (q.get('ruleId')) { params.push(q.get('ruleId')); clauses.push(`rule_id=$${params.length}`); }
        { const scoped = scopedAdvertiserClause(requester, params); if (scoped) clauses.push(scoped); }
        const rows = await pgPool.query(`SELECT * FROM automation_runs WHERE ${clauses.join(' AND ')} ORDER BY started_at DESC LIMIT 200`, params);
        return sendJson(res, 200, { items: rows.rows });
      }
      // 콘텐츠 제작소(스튜디오)에서 발행된 블로그 글을 자동화 현황에 보여줍니다.
      // 스튜디오와 같은 Neon DB·같은 테넌트의 blog_projects를 읽기만 합니다.
      // 발행 기준: 상태가 '발행(published)'이거나 발행 URL이 입력된 글.
      // 발행 시각: 스튜디오가 기록한 publishedAt, 없으면 마지막 수정 시각(updated_at).
      if (req.method === 'GET' && pathname === '/api/automation/blog-publications') {
        const q = new URL(req.url, 'http://x').searchParams;
        const days = Math.min(90, Math.max(1, Number(q.get('days')) || 30));
        const clauses = ['b.tenant_id=$1', `(b.data->>'status' = 'published' OR COALESCE(b.data->>'publishedUrl', '') <> '')`];
        const params = [tenantId];
        if (!requester.isOwner && requester.advertiserIds) { params.push(requester.advertiserIds); clauses.push(`b.advertiser_id = ANY($${params.length}::uuid[])`); }
        params.push(days);
        try {
          const rows = await pgPool.query(
            `SELECT b.id, b.advertiser_id::text AS advertiser_id, b.data, b.updated_at,
                    COALESCE(NULLIF(b.data->>'publishedAt', '')::timestamptz, b.updated_at) AS published_at,
                    a.name AS advertiser_name
               FROM blog_projects b LEFT JOIN advertisers a ON a.id = b.advertiser_id
              WHERE ${clauses.join(' AND ')}
                AND COALESCE(NULLIF(b.data->>'publishedAt', '')::timestamptz, b.updated_at) >= now() - ($${params.length}::int * interval '1 day')
              ORDER BY published_at DESC LIMIT 100`, params);
          return sendJson(res, 200, { items: rows.rows.map(r => {
            const d = r.data || {};
            return {
              id: r.id,
              advertiserId: r.advertiser_id,
              advertiserName: r.advertiser_name || d.advertiserName || '',
              title: d.selectedTitle || d.primaryKeyword || '제목 미정',
              platform: d.platform || '',
              status: d.status || '',
              publishedUrl: d.publishedUrl || '',
              publishedAt: r.published_at,
            };
          }) });
        } catch (error) {
          // blog_projects 테이블이 아직 없는 환경(스튜디오 미배포)이면 빈 목록을 돌려줍니다.
          if (error?.code === '42P01') return sendJson(res, 200, { items: [] });
          throw error;
        }
      }
      if (req.method === 'GET' && pathname === '/api/automation/notifications') {
        const clauses = ['tenant_id=$1']; const params = [tenantId];
        { const scoped = scopedAdvertiserClause(requester, params); if (scoped) clauses.push(scoped); }
        const rows = await pgPool.query(`SELECT * FROM automation_notifications WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`, params);
        return sendJson(res, 200, { items: rows.rows });
      }
      const notifReadMatch = pathname.match(/^\/api\/automation\/notifications\/([^/]+)\/read$/);
      if (notifReadMatch && req.method === 'PATCH') {
        const params = [tenantId, notifReadMatch[1]]; const clauses = ['tenant_id=$1', 'id=$2'];
        { const scoped = scopedAdvertiserClause(requester, params); if (scoped) clauses.push(scoped); }
        await pgPool.query(`UPDATE automation_notifications SET read_at=now() WHERE ${clauses.join(' AND ')}`, params);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ── 광고주 AI 키 연결 (설정 > AI 사용량) ─────────────────────────────────
    // 키는 시험 호출이 통과해야 저장되고, 암호화(SECRET_ENCRYPTION_KEY)해서만 보관합니다. 원문은 절대 돌려주지 않습니다.
    if (pathname === '/api/ai-keys' || pathname.startsWith('/api/ai-keys/')) {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!pgPool) return sendJson(res, 503, { error: 'DB가 연결되지 않았습니다.' });
      const tenantId = await getCurrentTenantId();
      if (!tenantId) return sendJson(res, 500, { error: '테넌트를 확인할 수 없습니다.' });

      if (req.method === 'GET' && pathname === '/api/ai-keys') {
        const advertisers = (await accessibleAdvertisers(requester, tenantId)).filter(a => canManageAiKey(requester, a.id));
        const ids = advertisers.map(a => a.id);
        const rows = ids.length
          ? (await pgPool.query(`SELECT * FROM advertiser_ai_keys WHERE tenant_id=$1 AND advertiser_id::text = ANY($2::text[])`, [tenantId, ids])).rows
          : [];
        const byId = new Map(rows.map(r => [String(r.advertiser_id), r]));
        return sendJson(res, 200, {
          encryptionReady: Boolean(ENCRYPTION_KEY),
          company: { configured: aiInsightsConfigured(), provider: AI_INSIGHTS_PROVIDER === 'openai' ? 'openai' : 'anthropic' },
          defaultModels: { openai: defaultAiModelFor('openai'), anthropic: defaultAiModelFor('anthropic') },
          items: advertisers.map(a => ({ advertiserId: a.id, advertiserName: a.name, ...aiKeyView(byId.get(a.id)) })),
        });
      }

      const keyMatch = pathname.match(/^\/api\/ai-keys\/([0-9a-fA-F-]{36})(\/check)?$/);
      if (!keyMatch) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
      const advertiserId = keyMatch[1];
      if (!canManageAiKey(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주의 AI 키를 관리할 권한이 없습니다.' });
      const adv = await pgPool.query(`SELECT name FROM advertisers WHERE id=$1 AND tenant_id=$2`, [advertiserId, tenantId]);
      if (!adv.rows.length) return sendJson(res, 404, { error: '광고주를 찾을 수 없습니다.' });
      const advertiserName = adv.rows[0].name;

      if (req.method === 'PUT' && !keyMatch[2]) {
        if (!ENCRYPTION_KEY) return sendJson(res, 400, { error: '서버에 암호화 키(SECRET_ENCRYPTION_KEY)가 없어 AI 키를 안전하게 저장할 수 없어요. Railway Variables에 먼저 넣어 주세요.' });
        const body = await readJson(req);
        const provider = normalizeAiProvider(body.provider);
        const apiKey = String(body.apiKey ?? '').trim();
        const formatError = aiKeyFormatError(provider, apiKey);
        if (formatError) return sendJson(res, 400, { error: formatError });
        const model = normalizeAiModel(body.model);
        if (body.model && !model) return sendJson(res, 400, { error: '모델 이름은 영문·숫자·점·하이픈만 쓸 수 있어요. 비우면 기본 모델을 써요.' });
        try { await testAdvertiserAiKey(provider, apiKey, model); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message || '키를 확인하지 못했어요.' }); }
        const encrypted = encryptSecret(apiKey);
        const r = await pgPool.query(
          `INSERT INTO advertiser_ai_keys (tenant_id, advertiser_id, provider, key_encrypted, key_hint, model, last_checked_at, last_error, updated_by_name)
           VALUES ($1,$2,$3,$4,$5,$6,now(),NULL,$7)
           ON CONFLICT (advertiser_id) DO UPDATE SET provider=EXCLUDED.provider, key_encrypted=EXCLUDED.key_encrypted, key_hint=EXCLUDED.key_hint,
             model=EXCLUDED.model, last_checked_at=now(), last_error=NULL, updated_by_name=EXCLUDED.updated_by_name, updated_at=now()
           RETURNING *`,
          [tenantId, advertiserId, provider, encrypted, aiKeyHint(apiKey), model || null, actorNameOf(requester)],
        );
        addLog({ action: 'advertiser_ai_key_connect', advertiserId, advertiserName, provider, keyHint: aiKeyHint(apiKey), model: model || null, actorId: requester.isOwner ? 'owner' : requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, { advertiserId, advertiserName, ...aiKeyView(r.rows[0]) });
      }

      if (req.method === 'POST' && keyMatch[2]) {
        let key;
        try { key = await loadAdvertiserAiKey(tenantId, advertiserId); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message }); }
        if (!key) return sendJson(res, 404, { error: '이 광고주에는 연결된 AI 키가 없어요.' });
        let lastError = null;
        try { await testAdvertiserAiKey(key.provider, key.apiKey, key.model); } catch (err) { lastError = err?.message || '키를 확인하지 못했어요.'; }
        const r = await pgPool.query(`UPDATE advertiser_ai_keys SET last_checked_at=now(), last_error=$3 WHERE tenant_id=$1 AND advertiser_id=$2 RETURNING *`, [tenantId, advertiserId, lastError]);
        return sendJson(res, 200, { advertiserId, advertiserName, ok: !lastError, ...aiKeyView(r.rows[0]) });
      }

      if (req.method === 'DELETE' && !keyMatch[2]) {
        const r = await pgPool.query(`DELETE FROM advertiser_ai_keys WHERE tenant_id=$1 AND advertiser_id=$2 RETURNING provider, key_hint`, [tenantId, advertiserId]);
        if (r.rows.length) addLog({ action: 'advertiser_ai_key_disconnect', advertiserId, advertiserName, provider: r.rows[0].provider, keyHint: r.rows[0].key_hint, actorId: requester.isOwner ? 'owner' : requester.id, actorName: actorNameOf(requester) });
        return sendJson(res, 200, { advertiserId, advertiserName, connected: false });
      }
      return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    }

    // 광고주별 AI 호출 사용량(ai_call_logs). 볼 수 있는 광고주 것만, 전체 담당 직원은 '광고주 지정 없음' 호출도 봅니다.
    if (req.method === 'GET' && pathname === '/api/ai-usage/by-advertiser') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (!pgPool) return sendJson(res, 503, { error: 'DB가 연결되지 않았습니다.' });
      const tenantId = await getCurrentTenantId();
      const days = normalizeUsageDays(new URL(req.url, 'http://x').searchParams.get('days'));
      const scope = advertiserScopeOf(requester);
      const params = [tenantId, days];
      let scopeSql = '';
      if (Array.isArray(scope)) { params.push(scope); scopeSql = ' AND advertiser_id::text = ANY($3::text[])'; }
      const r = await pgPool.query(
        `SELECT advertiser_id, key_source, provider, feature, COUNT(*)::int AS calls, COUNT(*) FILTER (WHERE NOT ok)::int AS failures,
                COALESCE(SUM(input_tokens),0)::bigint AS input_tokens, COALESCE(SUM(output_tokens),0)::bigint AS output_tokens
           FROM ai_call_logs WHERE tenant_id=$1 AND created_at >= now() - ($2::int * interval '1 day')${scopeSql}
          GROUP BY advertiser_id, key_source, provider, feature`, params);
      const names = Object.fromEntries((await accessibleAdvertisers(requester, tenantId)).map(a => [a.id, a.name]));
      return sendJson(res, 200, { days, items: summarizeAiCalls(r.rows, names) });
    }

    if (pathname === '/api/usage-events' || pathname === '/api/usage-events/check') {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();

      if (req.method === 'GET' && pathname === '/api/usage-events/check') {
        const q = new URL(req.url, 'http://x').searchParams;
        const advertiserId = q.get('advertiserId'); const feature = q.get('feature');
        if (!advertiserId || !feature) return sendJson(res, 400, { error: 'advertiserId와 feature가 필요합니다.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        return sendJson(res, 200, await canUseFeatureCheck(tenantId, advertiserId, feature));
      }

      if (req.method === 'GET' && pathname === '/api/usage-events') {
        const q = new URL(req.url, 'http://x').searchParams;
        const clauses = ['tenant_id = $1']; const params = [tenantId];
        if (q.get('advertiserId')) {
          if (!canAccessAdvertiser(requester, q.get('advertiserId'))) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
          params.push(q.get('advertiserId')); clauses.push(`advertiser_id = $${params.length}`);
        } else if (!requester.isOwner && requester.advertiserIds) {
          params.push(requester.advertiserIds); clauses.push(`advertiser_id = ANY($${params.length}::uuid[])`);
        }
        if (q.get('feature')) { params.push(q.get('feature')); clauses.push(`feature = $${params.length}`); }
        const rows = await pgPool.query(`SELECT * FROM usage_events WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 500`, params);
        return sendJson(res, 200, { items: rows.rows });
      }

      if (req.method === 'POST' && pathname === '/api/usage-events') {
        const body = await readJson(req);
        const advertiserId = cleanText(body.advertiserId || '', 120);
        const feature = cleanText(body.feature || '', 40);
        const action = cleanText(body.action || '', 40);
        if (!advertiserId || !feature || !action) return sendJson(res, 400, { error: 'advertiserId, feature, action이 필요합니다.' });
        if (!canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        // recordUsageOnce와 동일한 규칙: sourceId가 이미 기록되어 있으면 중복 집계하지 않고 기존 값을 그대로 돌려줍니다.
        if (body.sourceId) {
          const existing = await pgPool.query('SELECT * FROM usage_events WHERE advertiser_id=$1 AND feature=$2 AND action=$3 AND source_id=$4 LIMIT 1', [advertiserId, feature, action, body.sourceId]);
          if (existing.rows.length) return sendJson(res, 200, existing.rows[0]);
        }
        const sub = await ensureAdvertiserSubscription(tenantId, advertiserId);
        const insert = await pgPool.query(
          `INSERT INTO usage_events (tenant_id, advertiser_id, subscription_id, feature, action, quantity, source_id, provider, provider_cost, ai_cost)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
          [tenantId, advertiserId, sub.id, feature, action, Number(body.quantity) || 1, body.sourceId || null, body.provider || null, body.providerCost ?? null, body.aiCost ?? null]
        );
        return sendJson(res, 201, insert.rows[0]);
      }
    }

    if (pathname.startsWith('/api/competitors')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const tenantId = await getCurrentTenantId();
      const detailMatch = pathname.match(/^\/api\/competitors\/([^/]+)$/);

      if (req.method === 'GET' && pathname === '/api/competitors') {
        const requester = req.requester;
        if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
        const q = new URL(req.url, 'http://x').searchParams;
        const clauses = ['c.tenant_id = $1']; const params = [tenantId];
        if (q.get('advertiserId')) { params.push(q.get('advertiserId')); clauses.push(`c.advertiser_id = $${params.length}`); }
        // 권한 분리: 광고주 범위가 제한된 팀원에게는 그 범위의 광고주(+전사 공통, advertiser_id NULL)만 보여줍니다.
        if (!requester.isOwner && requester.advertiserIds) {
          params.push(requester.advertiserIds); clauses.push(`(c.advertiser_id = ANY($${params.length}::uuid[]) OR c.advertiser_id IS NULL)`);
        }
        const rows = await pgPool.query(
          `SELECT c.*, a.name as advertiser_name,
             (SELECT count(*) FROM references_store r WHERE r.competitor_id = c.id) as observation_count
           FROM competitors c LEFT JOIN advertisers a ON a.id = c.advertiser_id
           WHERE ${clauses.join(' AND ')} ORDER BY c.created_at DESC`, params);
        return sendJson(res, 200, { items: rows.rows });
      }

      if (req.method === 'POST' && pathname === '/api/competitors') {
        const body = await readJson(req);
        if (!body.name || !String(body.name).trim()) return sendJson(res, 400, { error: '경쟁사명이 필요합니다.' });
        if (body.advertiserId && !canAccessAdvertiser(req.requester, body.advertiserId)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
        const insert = await pgPool.query(
          `INSERT INTO competitors (tenant_id, advertiser_id, name, industry, website_url, channels, priority, status, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [tenantId, body.advertiserId || null, cleanText(body.name, 200), cleanText(body.industry || '', 100) || null,
           cleanText(body.websiteUrl || '', 500) || null, JSON.stringify(body.channels || []),
           body.priority || 'normal', body.status || 'active', body.createdBy || 'admin']
        );
        return sendJson(res, 201, insert.rows[0]);
      }

      if (req.method === 'PATCH' && detailMatch) {
        const existing = await pgPool.query(`SELECT advertiser_id FROM competitors WHERE id=$1 AND tenant_id=$2`, [detailMatch[1], tenantId]);
        if (!existing.rows.length) return sendJson(res, 404, { error: '경쟁사를 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, existing.rows[0].advertiser_id)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
        const body = await readJson(req);
        const sets = []; const params = [detailMatch[1], tenantId];
        const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (body.advertiserId !== undefined) set('advertiser_id', body.advertiserId || null);
        if (body.name !== undefined) set('name', cleanText(body.name, 200));
        if (body.industry !== undefined) set('industry', cleanText(body.industry || '', 100) || null);
        if (body.websiteUrl !== undefined) set('website_url', cleanText(body.websiteUrl || '', 500) || null);
        if (body.channels !== undefined) set('channels', JSON.stringify(body.channels || []));
        if (body.priority !== undefined) set('priority', body.priority);
        if (body.status !== undefined) set('status', body.status);
        if (!sets.length) return sendJson(res, 400, { error: '변경할 값이 없습니다.' });
        const upd = await pgPool.query(`UPDATE competitors SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND tenant_id = $2 RETURNING *`, params);
        if (!upd.rows.length) return sendJson(res, 404, { error: '경쟁사를 찾을 수 없습니다.' });
        return sendJson(res, 200, upd.rows[0]);
      }

      if (req.method === 'DELETE' && detailMatch) {
        const existing = await pgPool.query(`SELECT advertiser_id FROM competitors WHERE id=$1 AND tenant_id=$2`, [detailMatch[1], tenantId]);
        if (!existing.rows.length) return sendJson(res, 404, { error: '경쟁사를 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, existing.rows[0].advertiser_id)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
        // 경쟁사 추적을 중단해도, 이미 수집·태그·다른 곳에 활용됐을 수 있는 관찰 소재 자체는
        // 지우지 않고 '어느 경쟁사인지'만 연결 해제합니다(SET NULL) - 콘텐츠 유실 방지.
        await pgPool.query(`UPDATE references_store SET competitor_id = NULL WHERE competitor_id = $1`, [detailMatch[1]]);
        await pgPool.query(`DELETE FROM competitors WHERE id = $1 AND tenant_id = $2`, [detailMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }
    }

    // ── AI 심층 분석 (인사이트 > AI 추천) ────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/ai/recommendations') {
      const body = await readJson(req);
      let aiCtx;
      try { aiCtx = await aiContextFor(req, 'ai-analysis', body); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message || 'AI 키를 확인하지 못했습니다.' }); }
      if (!aiReadyFor(aiCtx)) return sendJson(res, 400, { error: `AI 추천이 아직 연결되지 않았습니다(${AI_INSIGHTS_PROVIDER === 'openai' ? 'AI_INSIGHTS_API_KEY' : 'ANTHROPIC_API_KEY'} 미설정).`, configured: false });
      // 유형별 분석 기준이 길어져도 추천 목록이 잘리지 않도록 20000자까지 받습니다(프론트가 19000자 안으로 맞춰 보냄).
      const userPrompt = cleanText(body.prompt || '', 20000);
      if (!userPrompt) return sendJson(res, 400, { error: 'prompt가 필요합니다.' });
      // 안전 규칙은 클라이언트가 조작할 수 없도록 반드시 서버가 시스템 프롬프트로 강제합니다.
      const systemPrompt = [
        '당신은 광고 운영 데이터를 해석하는 보조 분석가입니다. 아래 규칙을 반드시 지키세요.',
        '1) 제공되지 않은 수치를 만들지 않는다.',
        '2) 근거 없는 원인을 확정하지 않는다 - 가능성으로만 표현한다.',
        '3) 추정은 반드시 추정이라고 표시한다.',
        '4) 광고비 조정은 검토안으로만 제시하고, 즉시 실행 가능한 것처럼 말하지 않는다.',
        '5) 사용자 메시지에 제공된 광고주명·캠페인/소재/키워드 이름·매체명·수치가 있으면 반드시 findings와 actions에 그대로 인용한다. "여러 캠페인", "일부 소재"처럼 뭉뚱그리지 말고 실제 이름을 명시한다.',
        '6) 각 finding의 title 또는 description에 매체명(네이버/메타/카카오 등)을 반드시 함께 표기한다 - 매체명을 빼고 캠페인명만 쓰지 않는다.',
        '7) 제공된 목록에 캠페인·소재·키워드 유형이 섞여 있으면, findings가 한 유형에만 쏠리지 않도록 각 유형에서 최소 1개 이상 다룬다(단, 실제로 문제가 되는 항목이 있을 때만 - 없는 유형까지 억지로 만들지 않는다).',
        '',
        '반드시 아래 JSON 형식으로만 응답하세요. 코드블록이나 설명 텍스트 없이 순수 JSON만 출력합니다.',
        '{"executiveSummary":"전체 요약(2~3문장)","findings":[{"title":"","description":"","evidenceIds":[],"confidence":"low|medium|high"}],"actions":[{"priority":1,"action":"","reason":"","targetType":""}],"cautions":["..."]}',
      ].join('\n');
      try {
        const raw = await callAiInsights(systemPrompt, userPrompt, aiCtx);
        const cleaned = raw.trim().replace(/^```json\s*|```$/g, '');
        let parsed;
        try { parsed = JSON.parse(cleaned); } catch { return sendJson(res, 502, { error: 'AI 응답 형식이 올바르지 않습니다.' }); }
        return sendJson(res, 200, parsed);
      } catch (err) {
        return sendJson(res, 502, { error: err instanceof Error ? err.message : 'AI 분석 요청에 실패했습니다.' });
      }
    }

    // ── AI 기반 월간 보고서/다음달 제안서 인사이트 (규칙 기반 문구 대신 AI가 작성) ──
    if (req.method === 'POST' && pathname === '/api/ai/report-insights') {
      const body = await readJson(req);
      let aiCtx;
      try { aiCtx = await aiContextFor(req, 'report-insights', body); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message || 'AI 키를 확인하지 못했습니다.' }); }
      if (!aiReadyFor(aiCtx)) return sendJson(res, 400, { error: `AI 추천이 아직 연결되지 않았습니다(${AI_INSIGHTS_PROVIDER === 'openai' ? 'AI_INSIGHTS_API_KEY' : 'ANTHROPIC_API_KEY'} 미설정).`, configured: false });
      const kind = body.kind === 'proposal' ? 'proposal' : 'report'; // 'report' | 'proposal'
      const advertiserName = cleanText(body.advertiserName || '', 120);
      const current = body.current || {}; const previous = body.previous || {};
      const mediaTable = Array.isArray(body.mediaTable) ? body.mediaTable.slice(0, 20) : [];
      if (!advertiserName || !mediaTable.length) return sendJson(res, 400, { error: '보고서 데이터가 부족합니다. 먼저 보고서를 생성하세요.' });
      // 화면 계산 숫자를 AI에게 그대로 주고, 그 숫자를 근거로만 문장을 쓰게 합니다 - 숫자를
      // 새로 만들거나 다르게 계산하면 화면에 보이는 KPI와 모순되는 문장이 나올 수 있습니다.
      const dataBlock = JSON.stringify({ advertiserName, thisMonth: current, previousMonth: previous, byMedia: mediaTable }, null, 0);
      const systemPrompt = [
        '당신은 광고 성과 데이터를 바탕으로 짧은 한국어 인사이트 문장을 쓰는 보조 마케팅 분석가입니다.',
        '반드시 아래 규칙을 지키세요.',
        '1) 사용자가 제공한 JSON 데이터에 있는 숫자만 사용한다 - 새로운 숫자를 만들거나 다시 계산하지 않는다.',
        '2) 근거 없는 원인을 확정하지 않는다 - "~로 보입니다", "~일 가능성이 있습니다"처럼 표현한다.',
        kind === 'proposal' ? '3) 다음 달 예산·운영 방향은 검토 제안으로만 표현하고, 확정된 지시처럼 말하지 않는다.' : '3) 실적 해석에 집중하고, 다음 달 예산 조정은 검토 제안으로만 언급한다.',
        '4) 반드시 JSON 배열로만 응답한다. 각 항목은 한 문장(80자 내외)의 한국어 문자열이다. 코드블록·설명 없이 순수 JSON 배열만 출력한다.',
        '5) 3~5개 문장을 작성한다.',
        '6) byMedia 배열에 있는 실제 매체명(platform)과 그 매체의 구체적인 수치(광고비·ROAS·CPA 등)를 문장에 그대로 인용한다 - "일부 매체는", "전반적으로" 같이 뭉뚱그리지 말고 어느 매체의 어떤 수치인지 명시한다.',
        '7) 매체 간 비교(예: A매체가 B매체보다 ROAS가 높음)가 가능하면 실제 수치 차이를 근거로 언급한다.',
      ].join('\n');
      const userPrompt = `${kind === 'proposal' ? '다음 달 제안서용 인사이트를' : '월간 보고서용 인사이트를'} 아래 데이터를 근거로 작성하세요.\n\n${dataBlock}`;
      try {
        const raw = await callAiInsights(systemPrompt, userPrompt, aiCtx);
        const cleaned = raw.trim().replace(/^```json\s*|```$/g, '').replace(/^```\s*|```$/g, '');
        let parsed;
        try { parsed = JSON.parse(cleaned); } catch { return sendJson(res, 502, { error: 'AI 응답 형식이 올바르지 않습니다.' }); }
        if (!Array.isArray(parsed)) return sendJson(res, 502, { error: 'AI 응답 형식이 올바르지 않습니다.' });
        return sendJson(res, 200, { insights: parsed.map(x => cleanText(String(x), 200)).filter(Boolean) });
      } catch (err) {
        return sendJson(res, 502, { error: err instanceof Error ? err.message : 'AI 인사이트 생성에 실패했습니다.' });
      }
    }

    // ── AI 이미지 생성 (콘텐츠 > 이미지 제작) ────────────────────────────
    // callExternalImageAi/imageAiStatus는 이미 구현되어 있었지만, 실제로 호출하는
    // API 라우트가 없어서 IMAGE_AI_API_KEY를 설정해도 항상 404가 나던 상태였습니다.
    // ── 날씨 시즌 광고 캘린더 ──────────────────────────────────────────
    if (req.method === 'GET' && pathname === '/api/weather/status') {
      return sendJson(res, 200, { configured: weatherApiConfigured() });
    }
    if (req.method === 'GET' && pathname === '/api/weather/suggestions') {
      if (!weatherApiConfigured()) return sendJson(res, 400, { error: '날씨 API가 아직 연결되지 않았습니다(WEATHER_API_KEY 미설정).', configured: false });
      const q = new URL(req.url, 'http://x').searchParams;
      const region = cleanText(q.get('region') || '서울', 60);
      const industry = q.get('industry') || null;
      try {
        const weather = await fetchWeather(region);
        const tenantId = await getCurrentTenantId();
        const rulesRes = await pgPool.query('SELECT * FROM weather_creative_rules WHERE tenant_id=$1', [tenantId]);
        const matched = matchWeatherRules(weather, rulesRes.rows, industry);
        return sendJson(res, 200, { weather, matched });
      } catch (error) {
        return sendJson(res, error?.status || 502, { error: error?.message || '날씨 정보를 가져오지 못했습니다.' });
      }
    }
    if (pathname.startsWith('/api/weather-rules')) {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      // 날씨·시즌 규칙은 회사 전체가 같이 쓰는 데이터라 광고주 계정은 보지도 고치지도 않습니다(광고주 계정은 '일정 이벤트'만).
      if (requester.isAdvertiserAccount) return sendJson(res, 403, { error: '광고주 계정에서는 쓸 수 없는 메뉴예요.' });
      const tenantId = await getCurrentTenantId();
      if (req.method === 'GET' && pathname === '/api/weather-rules') {
        const rows = await pgPool.query('SELECT * FROM weather_creative_rules WHERE tenant_id=$1 ORDER BY created_at DESC', [tenantId]);
        return sendJson(res, 200, { items: rows.rows });
      }
      if (req.method === 'POST' && pathname === '/api/weather-rules') {
        const body = await readJson(req);
        const condition = cleanText(body.condition || '', 20);
        if (!['rain', 'snow', 'hot', 'cold', 'clear', 'clouds'].includes(condition)) return sendJson(res, 400, { error: '올바른 날씨 조건을 선택하세요.' });
        const recommendedMessage = cleanText(body.recommendedMessage || '', 300);
        if (!recommendedMessage) return sendJson(res, 400, { error: '추천 메시지를 입력하세요.' });
        const insert = await pgPool.query(
          `INSERT INTO weather_creative_rules (tenant_id, condition, temp_min, temp_max, industry, recommended_message, recommended_tags, enabled)
           VALUES ($1,$2,$3,$4,$5,$6,$7,true) RETURNING *`,
          [tenantId, condition, body.tempMin ?? null, body.tempMax ?? null, cleanText(body.industry || '', 60) || null, recommendedMessage, Array.isArray(body.tags) ? body.tags : []]
        );
        return sendJson(res, 201, insert.rows[0]);
      }
      const ruleMatch = pathname.match(/^\/api\/weather-rules\/([^/]+)$/);
      if (req.method === 'DELETE' && ruleMatch) {
        await pgPool.query('DELETE FROM weather_creative_rules WHERE id=$1 AND tenant_id=$2', [ruleMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'PATCH' && ruleMatch) {
        const body = await readJson(req);
        await pgPool.query('UPDATE weather_creative_rules SET enabled=$3 WHERE id=$1 AND tenant_id=$2', [ruleMatch[1], tenantId, Boolean(body.enabled)]);
        return sendJson(res, 200, { ok: true });
      }
    }
    if (pathname.startsWith('/api/season-events')) {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      // 날씨·시즌 규칙은 회사 전체가 같이 쓰는 데이터라 광고주 계정은 보지도 고치지도 않습니다(광고주 계정은 '일정 이벤트'만).
      if (requester.isAdvertiserAccount) return sendJson(res, 403, { error: '광고주 계정에서는 쓸 수 없는 메뉴예요.' });
      const tenantId = await getCurrentTenantId();
      if (req.method === 'GET' && pathname === '/api/season-events') {
        const rows = await pgPool.query('SELECT * FROM season_events WHERE tenant_id=$1 ORDER BY date ASC', [tenantId]);
        return sendJson(res, 200, rows.rows);
      }
      if (req.method === 'POST' && pathname === '/api/season-events') {
        const body = await readJson(req);
        const title = cleanText(body.title || '', 120);
        if (!title) return sendJson(res, 400, { error: '일정명을 입력하세요.' });
        const insert = await pgPool.query(
          `INSERT INTO season_events (tenant_id, date, title, type, region, severity, recommendation, label, tone, subtitle, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'예정') RETURNING *`,
          [tenantId, body.date || new Date().toISOString().slice(0, 10), title, cleanText(body.type || 'season', 20),
           cleanText(body.region || '', 60) || null, cleanText(body.severity || '', 20) || null, cleanText(body.recommendation || '', 300) || null,
           cleanText(body.label || '', 20), cleanText(body.tone || '#2563eb', 20), cleanText(body.subtitle || '', 200)]
        );
        return sendJson(res, 201, insert.rows[0]);
      }
      const eventMatch = pathname.match(/^\/api\/season-events\/([^/]+)$/);
      if (req.method === 'PATCH' && eventMatch) {
        const body = await readJson(req);
        await pgPool.query('UPDATE season_events SET status=$3 WHERE id=$1 AND tenant_id=$2', [eventMatch[1], tenantId, body.status || '예정']);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'DELETE' && eventMatch) {
        await pgPool.query('DELETE FROM season_events WHERE id=$1 AND tenant_id=$2', [eventMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }
    }

    if (req.method === 'GET' && pathname === '/api/images/ai-status') {
      return sendJson(res, 200, imageAiStatus());
    }
    if (req.method === 'POST' && pathname === '/api/images/generate') {
      if (!imageAiConfigured()) return sendJson(res, 400, { error: IMAGE_NOT_CONNECTED_MESSAGE, configured: false });
      const body = await readJson(req);
      const plan = {
        visualType: cleanText(body.visualType || '', 60), subject: cleanText(body.subject || '', 200),
        background: cleanText(body.background || '', 200), mainText: cleanText(body.mainText || '', 100),
        ratio: cleanText(body.ratio || '1:1', 10), extraPrompt: cleanText(body.extraPrompt || '', 500),
      };
      try {
        const result = await callExternalImageAi(plan);
        return sendJson(res, 200, { generator: imageAiProvider(), images: result.images, prompt: result.prompt });
      } catch (err) {
        return sendJson(res, err?.status === 429 ? 429 : 502, { error: err instanceof Error ? err.message : 'AI 이미지 생성에 실패했습니다.' });
      }
    }

    // ── AI 광고 문구 생성 (AI 자동화 > 광고 문구 자동 생성) ───────────────
    // 마찬가지로 callExternalAdCopyAi/adCopyAiStatus는 구현되어 있었지만 호출할
    // 라우트가 없었습니다. 미설정 시에는 프론트가 템플릿 기반으로 대체하므로
    // 여기서는 "미설정"만 정직하게 응답하면 됩니다.
    if (req.method === 'GET' && pathname === '/api/ad-copy/ai-status') {
      return sendJson(res, 200, adCopyAiStatus());
    }
    if (req.method === 'POST' && pathname === '/api/ad-copy/generate') {
      const body = await readJson(req);
      let aiCtx;
      try { aiCtx = await aiContextFor(req, 'ad-copy', body); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message || 'AI 키를 확인하지 못했습니다.' }); }
      if (!aiCtx.key && !adCopyAiConfigured()) return sendJson(res, 400, { error: '광고 문구 AI가 아직 연결되지 않았습니다(AD_COPY_AI_PROVIDER 미설정).', configured: false });
      const brief = {
        advertiserName: cleanText(body.advertiserName || '', 120), channel: cleanText(body.channel || '', 60), productName: cleanText(body.productName || '', 120),
        objective: cleanText(body.objective || '', 60), targetAudience: cleanText(body.targetAudience || '', 200), keyBenefit: cleanText(body.keyBenefit || '', 300),
        hookType: cleanText(body.hookType || '', 60), tone: cleanText(body.tone || '', 60), cta: cleanText(body.cta || '', 40),
        variantCount: Math.min(Math.max(Number(body.variantCount) || 3, 1), 10),
      };
      try {
        const variants = await callExternalAdCopyAi(brief, aiCtx);
        return sendJson(res, 200, { generator: aiCtx.key ? aiCtx.key.provider : AD_COPY_AI_PROVIDER, keySource: aiCtx.key ? 'advertiser' : 'company', variants });
      } catch (err) {
        return sendJson(res, 502, { error: err instanceof Error ? err.message : 'AI 광고 문구 생성에 실패했습니다.' });
      }
    }

    // ── 콘텐츠 제작(광고 제작/영상 대본/문서) AI 생성 - ChatGPT/Claude 공용 디스패처 재사용 ──
    // 예전엔 이 3개 화면이 완전히 수동 편집기였습니다(AI 호출 코드 자체가 없었음).
    // AI_INSIGHTS_PROVIDER/AI_INSIGHTS_API_KEY를 그대로 재사용하므로 별도 키 설정이
    // 필요 없습니다 - 이미 등록하신 ChatGPT 키로 바로 작동합니다.
    async function callContentAiJson(systemPrompt, userPrompt, aiCtx) {
      const raw = await callAiInsights(systemPrompt, userPrompt, aiCtx);
      const cleaned = raw.trim().replace(/^```json\s*|```$/g, '').replace(/^```\s*|```$/g, '');
      return JSON.parse(cleaned);
    }

    if (req.method === 'POST' && pathname === '/api/content/ad/generate') {
      const body = await readJson(req);
      let aiCtx;
      try { aiCtx = await aiContextFor(req, 'content-ad', body); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message || 'AI 키를 확인하지 못했습니다.' }); }
      if (!aiReadyFor(aiCtx)) return sendJson(res, 400, { error: `AI 광고 제작이 아직 연결되지 않았습니다(${AI_INSIGHTS_PROVIDER === 'openai' ? 'AI_INSIGHTS_API_KEY' : 'ANTHROPIC_API_KEY'} 미설정).`, configured: false });
      const brief = {
        advertiserName: cleanText(body.advertiserName || '', 120), channel: cleanText(body.channel || '', 60), objective: cleanText(body.objective || '', 60),
        target: cleanText(body.target || '', 200), keyBenefit: cleanText(body.keyBenefit || '', 300), hookType: cleanText(body.hookType || '', 60),
      };
      const systemPrompt = [
        '당신은 광고 소재 기획을 돕는 카피라이터입니다.',
        '1) 제공된 브리프 정보만 근거로 쓰고, 없는 제품 정보를 지어내지 않는다.',
        '2) 과장·의료광고성 표현, 확정적 효과 보장 문구는 쓰지 않는다.',
        '3) 반드시 JSON으로만 응답한다. 형식: {"hooks":["...","...","..."],"copyVariants":[{"label":"","angle":"","headline":"","description":"","body":"","cta":""}]}',
        '4) hooks는 3개, copyVariants는 3개 작성한다.',
      ].join('\n');
      const userPrompt = `아래 브리프로 광고 후킹 문구와 카피 시안을 작성하세요.\n${JSON.stringify(brief)}`;
      try {
        const parsed = await callContentAiJson(systemPrompt, userPrompt, aiCtx);
        return sendJson(res, 200, { hooks: parsed.hooks || [], copyVariants: parsed.copyVariants || [] });
      } catch (err) {
        return sendJson(res, 502, { error: err instanceof Error ? err.message : 'AI 광고 제작에 실패했습니다.' });
      }
    }

    if (req.method === 'POST' && pathname === '/api/content/video-script/generate') {
      const body = await readJson(req);
      let aiCtx;
      try { aiCtx = await aiContextFor(req, 'content-video-script', body); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message || 'AI 키를 확인하지 못했습니다.' }); }
      if (!aiReadyFor(aiCtx)) return sendJson(res, 400, { error: `AI 영상 대본 생성이 아직 연결되지 않았습니다(${AI_INSIGHTS_PROVIDER === 'openai' ? 'AI_INSIGHTS_API_KEY' : 'ANTHROPIC_API_KEY'} 미설정).`, configured: false });
      const brief = {
        advertiserName: cleanText(body.advertiserName || '', 120), videoType: cleanText(body.videoType || '', 60), targetSeconds: Number(body.targetSeconds) || 30,
        targetAudience: cleanText(body.targetAudience || '', 200), keyMessage: cleanText(body.keyMessage || '', 300), cta: cleanText(body.cta || '', 60),
      };
      const systemPrompt = [
        '당신은 짧은 영상 광고 대본을 쓰는 카피라이터입니다.',
        '1) 제공된 브리프만 근거로 쓰고, 없는 제품 정보를 지어내지 않는다.',
        '2) 장면은 0초부터 targetSeconds까지 순서대로 이어지게 나누고, 장면 간 시간이 겹치지 않게 한다.',
        '3) 반드시 JSON 배열로만 응답한다. 각 항목 형식: {"startSecond":0,"endSecond":3,"purpose":"hook|problem|solution|benefit|proof|cta|other","narration":"","caption":"","visual":""}',
        '4) 4~6개 장면으로 나눈다. 마지막 장면의 purpose는 반드시 "cta"이고 narration에 제공된 cta 문구를 반영한다.',
      ].join('\n');
      const userPrompt = `아래 브리프로 영상 대본 장면을 작성하세요.\n${JSON.stringify(brief)}`;
      try {
        const parsed = await callContentAiJson(systemPrompt, userPrompt, aiCtx);
        const scenes = Array.isArray(parsed) ? parsed : [];
        return sendJson(res, 200, { scenes });
      } catch (err) {
        return sendJson(res, 502, { error: err instanceof Error ? err.message : 'AI 영상 대본 생성에 실패했습니다.' });
      }
    }

    if (req.method === 'POST' && pathname === '/api/content/document/generate') {
      const body = await readJson(req);
      let aiCtx;
      try { aiCtx = await aiContextFor(req, 'content-document', body); } catch (err) { return sendJson(res, err?.status || 400, { error: err?.message || 'AI 키를 확인하지 못했습니다.' }); }
      if (!aiReadyFor(aiCtx)) return sendJson(res, 400, { error: `AI 문서 생성이 아직 연결되지 않았습니다(${AI_INSIGHTS_PROVIDER === 'openai' ? 'AI_INSIGHTS_API_KEY' : 'ANTHROPIC_API_KEY'} 미설정).`, configured: false });
      const brief = {
        advertiserName: cleanText(body.advertiserName || '', 120), documentType: cleanText(body.documentType || '기획서', 60), topic: cleanText(body.topic || '', 300),
      };
      const systemPrompt = [
        '당신은 마케팅 업무 문서 초안을 쓰는 보조 작성자입니다.',
        '1) 제공된 정보만 근거로 쓰고, 없는 실적 수치를 지어내지 않는다 - 수치가 필요한 부분은 "(실제 데이터 확인 필요)"라고 표시한다.',
        '2) 반드시 JSON 배열로만 응답한다. 각 항목 형식: {"type":"h1|h2|paragraph|checklist|callout","title":"","text":""}',
        '3) 5~8개 블록으로 구성한다. 첫 블록은 type h1으로 문서 제목을 담는다.',
      ].join('\n');
      const userPrompt = `아래 정보로 "${brief.documentType}" 문서 초안을 작성하세요.\n${JSON.stringify(brief)}`;
      try {
        const parsed = await callContentAiJson(systemPrompt, userPrompt, aiCtx);
        const blocks = Array.isArray(parsed) ? parsed : [];
        return sendJson(res, 200, { blocks });
      } catch (err) {
        return sendJson(res, 502, { error: err instanceof Error ? err.message : 'AI 문서 생성에 실패했습니다.' });
      }
    }

    if (pathname.startsWith('/api/references') || pathname.startsWith('/api/reference-')) {
      if (!pgPool) return sendJson(res, 400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
      const tenantId = await getCurrentTenantId();

      // 커넥터별 지원 현황(진짜 상태) 조회 - 화면에서 "준비중"/"API 권한 필요" 등을 표시하는 데 씁니다.
      if (req.method === 'GET' && pathname === '/api/references/connectors/status') {
        const status = Object.entries(REFERENCE_CONNECTORS).map(([key, c]) => ({
          key, platform: c.platform, label: c.label, referenceType: c.referenceType,
          implemented: c.implemented, capabilities: c.capabilities,
        }));
        return sendJson(res, 200, { connectors: status });
      }

      // 실시간 검색(아직 저장은 안 함) - 검색 결과를 보고 사용자가 골라서 저장합니다.
      if (req.method === 'POST' && pathname === '/api/references/search') {
        const body = await readJson(req);
        const connectorKey = cleanText(body.connector || '', 40);
        const connector = REFERENCE_CONNECTORS[connectorKey];
        if (!connector) return sendJson(res, 400, { error: `알 수 없는 커넥터입니다: ${connectorKey}` });
        const result = await connector.search({
          query: cleanText(body.query || '', 200),
          country: cleanText(body.country || '', 10),
          adType: cleanText(body.adType || '', 20),
          igUserId: cleanText(body.igUserId || '', 60),
          limit: Number(body.limit) || 25,
        });
        // 이미 저장된 레퍼런스는 검색 결과에 표시해서, 사용자가 "이미 수집됨"을 바로 알 수 있게 합니다.
        if (result.items.length) {
          const externalIds = result.items.map(i => i.externalId).filter(Boolean);
          const existing = externalIds.length
            ? await pgPool.query(`SELECT external_id FROM references_store WHERE tenant_id=$1 AND platform=$2 AND external_id = ANY($3::text[])`, [tenantId, connector.platform, externalIds])
            : { rows: [] };
          const existingSet = new Set(existing.rows.map(r => r.external_id));
          for (const item of result.items) item.alreadySaved = existingSet.has(item.externalId);
        }
        // apiFetch는 HTTP 상태가 200이 아니면 응답 본문의 message를 무시하고 res.statusText로
        // 대체해버려서, 항상 200으로 응답하고 성공/실패 여부는 body.status 필드로 구분합니다.
        return sendJson(res, 200, { ...result, platform: connector.platform, referenceType: connector.referenceType });
      }

      // 검색 결과(또는 수동 입력)를 실제로 저장합니다.
      if (req.method === 'POST' && pathname === '/api/references') {
        const body = await readJson(req);
        const item = body.item || {};
        const referenceType = cleanText(body.referenceType || item.referenceType || '', 30) || 'ORGANIC_CONTENT';
        const platform = cleanText(body.platform || item.platform || '', 30);
        if (!platform) return sendJson(res, 400, { error: 'platform이 필요합니다.' });
        // BOLA P0: 요청 body의 advertiserId가 현재 사용자 범위 안인지 검증합니다.
        const createUser = req.requester;
        if (body.advertiserId && !canAccessAdvertiser(createUser, body.advertiserId)) {
          return sendJson(res, 403, { error: '해당 광고주에 대한 레퍼런스를 생성할 권한이 없습니다.' });
        }
        const canonicalUrl = item.canonicalUrl ? item.canonicalUrl.split('?')[0] : null;
        const capturedAt = item.capturedAt || item.publishedAt || new Date().toISOString();
        try {
          const insert = await pgPool.query(
            `INSERT INTO references_store (
              tenant_id, advertiser_id, competitor_id, reference_type, platform, source_type, external_id, url, canonical_url,
              title, body, headline, description, cta, hook_types, author_id, author_name, author_followers,
              thumbnail_url, media_url, media_type, content_type, ad_status, ad_started_at,
              published_at, views, likes, comments, shares, saves, available_metrics, raw_text, transcript, raw_metadata,
              first_seen_at, last_seen_at, created_by
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37)
            RETURNING id`,
            [
              tenantId, body.advertiserId || null, body.competitorId || null, referenceType, platform, body.sourceType || 'collected',
              item.externalId || null, item.url || null, canonicalUrl,
              item.title || null, item.body || null, item.headline || null, item.description || null, item.cta || null,
              item.hookTypes || [],
              item.authorId || null, item.authorName || null, item.authorFollowers ?? null,
              item.thumbnailUrl || null, item.mediaUrl || null, item.mediaType || null, item.contentType || null,
              item.adStatus || null, item.adStartedAt || null, item.publishedAt || null,
              item.views ?? null, item.likes ?? null, item.comments ?? null, item.shares ?? null, item.saves ?? null,
              item.availableMetrics || [], item.rawText || null, item.transcript || null,
              item.rawMetadata ? JSON.stringify(item.rawMetadata) : null,
              capturedAt, capturedAt, body.createdBy || 'admin',
            ]
          );
          await addLog(tenantId, 'reference_saved', { platform, referenceType });
          return sendJson(res, 201, { id: insert.rows[0].id });
        } catch (err) {
          if (String(err?.code) === '23505') return sendJson(res, 409, { error: '이미 수집된 레퍼런스입니다.' });
          return sendJson(res, 500, { error: err instanceof Error ? err.message : '저장에 실패했습니다.' });
        }
      }

      // URL 직접 저장 - 가능한 경우 메타데이터(og:title 등)를 가져와 채웁니다.
      if (req.method === 'POST' && pathname === '/api/references/url') {
        const body = await readJson(req);
        const url = cleanText(body.url || '', 2000);
        if (!url) return sendJson(res, 400, { error: 'url이 필요합니다.' });
        // BOLA P0: 요청 body의 advertiserId가 현재 사용자 범위 안인지 검증합니다.
        const urlCreateUser = req.requester;
        if (body.advertiserId && !canAccessAdvertiser(urlCreateUser, body.advertiserId)) {
          return sendJson(res, 403, { error: '해당 광고주에 대한 레퍼런스를 생성할 권한이 없습니다.' });
        }
        // Task 4: SSRF 방어 — URL 검증 먼저 수행합니다.
        try { await validateSsrfUrl(url); } catch (ssrfErr) {
          return sendJson(res, ssrfErr.status || 400, { error: ssrfErr.message });
        }
        let title = body.title || null, thumbnailUrl = body.thumbnailUrl || null, siteName = null, description = body.description || null;
        try {
          const { text: html } = await ssrfSafeFetch(url);
          const og = (prop) => html.match(new RegExp(`<meta[^>]+property=["']og:${prop}["'][^>]+content=["']([^"']+)["']`, 'i'))?.[1]
            || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:${prop}["']`, 'i'))?.[1] || null;
          title = title || og('title') || html.match(/<title>([^<]+)<\/title>/i)?.[1] || null;
          thumbnailUrl = thumbnailUrl || og('image');
          description = description || og('description');
          siteName = og('site_name');
        } catch (err) {
          console.error('[reference-url 메타데이터 조회 실패]', err?.message || err);
          // 메타데이터를 못 가져와도 URL 자체는 저장할 수 있게 계속 진행합니다(사용자가 직접 입력 가능).
        }
        try {
          const insert = await pgPool.query(
            `INSERT INTO references_store (tenant_id, advertiser_id, reference_type, platform, source_type, url, canonical_url, title, description, thumbnail_url, published_at, created_by)
             VALUES ($1,$2,$3,$4,'manual_url',$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
            [tenantId, body.advertiserId || null, body.referenceType || 'ORGANIC_CONTENT', siteName || 'manual', url, url.split('?')[0], title, description, thumbnailUrl, body.publishedAt || null, body.createdBy || 'admin']
          );
          return sendJson(res, 201, { id: insert.rows[0].id, title, thumbnailUrl, description });
        } catch (err) {
          if (String(err?.code) === '23505') return sendJson(res, 409, { error: '이미 수집된 레퍼런스입니다.' });
          return sendJson(res, 500, { error: err instanceof Error ? err.message : '저장에 실패했습니다.' });
        }
      }

      // 목록 조회 (필터 다수 지원)
      if (req.method === 'GET' && pathname === '/api/references') {
        const requester = req.requester;
        if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
        const q = new URL(req.url, 'http://x').searchParams;
        const clauses = ['r.tenant_id = $1']; const params = [tenantId];
        const add = (sql, val) => { params.push(val); clauses.push(sql.replace('?', `$${params.length}`)); };
        if (q.get('referenceType')) add('r.reference_type = ?', q.get('referenceType'));
        if (q.get('platform')) add('r.platform = ?', q.get('platform'));
        if (q.get('advertiserId')) add('r.advertiser_id = ?', q.get('advertiserId'));
        if (q.get('status')) add('r.status = ?', q.get('status'));
        if (q.get('contentType')) add('r.content_type = ?', q.get('contentType'));
        if (q.get('from')) add('r.published_at >= ?', q.get('from'));
        if (q.get('to')) add('r.published_at <= ?', q.get('to'));
        if (q.get('query')) { const kw = `%${q.get('query')}%`; params.push(kw, kw); clauses.push(`(r.title ILIKE $${params.length - 1} OR r.body ILIKE $${params.length})`); }
        if (q.get('minViews')) add('r.views >= ?', Number(q.get('minViews')));
        if (q.get('minLikes')) add('r.likes >= ?', Number(q.get('minLikes')));
        if (q.get('minComments')) add('r.comments >= ?', Number(q.get('minComments')));
        if (q.get('minFollowers')) add('r.author_followers >= ?', Number(q.get('minFollowers')));
        if (q.get('collectionId')) { params.push(q.get('collectionId')); clauses.push(`r.id IN (SELECT reference_id FROM reference_collection_items WHERE collection_id = $${params.length})`); }
        if (q.get('competitorId')) add('r.competitor_id = ?', q.get('competitorId'));
        if (q.get('hasCompetitor') === 'true') clauses.push('r.competitor_id IS NOT NULL');
        if (q.get('tag')) { params.push(q.get('tag')); clauses.push(`r.id IN (SELECT tl.reference_id FROM reference_tag_links tl JOIN reference_tags t ON t.id=tl.tag_id WHERE t.name = $${params.length})`); }
        // 권한 분리: 광고주 범위가 제한된 팀원에게는 그 범위(+전사 공통, advertiser_id NULL)만 보여줍니다.
        if (!requester.isOwner && requester.advertiserIds) {
          params.push(requester.advertiserIds); clauses.push(`(r.advertiser_id = ANY($${params.length}::uuid[]) OR r.advertiser_id IS NULL)`);
        }
        const sortMap = { latest: 'r.published_at DESC NULLS LAST', views: 'r.views DESC NULLS LAST', likes: 'r.likes DESC NULLS LAST', comments: 'r.comments DESC NULLS LAST' };
        const sort = sortMap[q.get('sort')] || 'r.collected_at DESC';
        const limit = Math.min(Number(q.get('limit')) || 60, 200);
        const rows = await pgPool.query(
          `SELECT r.*, a.name as advertiser_name,
             COALESCE(json_agg(t.name) FILTER (WHERE t.name IS NOT NULL), '[]') as tags
           FROM references_store r
           LEFT JOIN advertisers a ON a.id = r.advertiser_id
           LEFT JOIN reference_tag_links tl ON tl.reference_id = r.id
           LEFT JOIN reference_tags t ON t.id = tl.tag_id
           WHERE ${clauses.join(' AND ')}
           GROUP BY r.id, a.name
           ORDER BY ${sort} LIMIT ${limit}`, params);
        // 계정 규모 대비 반응(팔로워 대비 조회/좋아요/댓글 비율)을 AI 없이 서버에서 직접 계산합니다.
        const items = rows.rows.map(r => {
          const followers = r.author_followers ? Number(r.author_followers) : null;
          const ratio = (v) => (followers && v != null) ? Number(v) / followers : null;
          return { ...r, viewFollowerRatio: ratio(r.views), likeFollowerRatio: ratio(r.likes), commentFollowerRatio: ratio(r.comments) };
        });
        return sendJson(res, 200, { items });
      }

      // 요약 KPI: 오늘 수집 / 이번 주 수집 / 저장한 레퍼런스 / 등록 키워드(수집 규칙 기준)
      if (req.method === 'GET' && pathname === '/api/references/summary') {
        const [today, week, total, rules] = await Promise.all([
          pgPool.query(`SELECT count(*) FROM references_store WHERE tenant_id=$1 AND collected_at >= CURRENT_DATE`, [tenantId]),
          pgPool.query(`SELECT count(*) FROM references_store WHERE tenant_id=$1 AND collected_at >= CURRENT_DATE - INTERVAL '7 days'`, [tenantId]),
          pgPool.query(`SELECT count(*) FROM references_store WHERE tenant_id=$1 AND status IN ('saved','used_in_production')`, [tenantId]),
          pgPool.query(`SELECT count(*) FROM reference_collection_rules WHERE tenant_id=$1 AND is_active=true`, [tenantId]),
        ]);
        return sendJson(res, 200, {
          todayCollected: Number(today.rows[0].count), weekCollected: Number(week.rows[0].count),
          savedReferences: Number(total.rows[0].count), activeKeywordRules: Number(rules.rows[0].count),
        });
      }

      // 상세 조회
      const detailMatch = pathname.match(/^\/api\/references\/([^/]+)$/);
      if (req.method === 'GET' && detailMatch) {
        const r = await pgPool.query(
          `SELECT r.*, a.name as advertiser_name, r.advertiser_id::text AS advertiser_id_text, COALESCE(json_agg(t.name) FILTER (WHERE t.name IS NOT NULL), '[]') as tags
           FROM references_store r LEFT JOIN advertisers a ON a.id=r.advertiser_id
           LEFT JOIN reference_tag_links tl ON tl.reference_id=r.id LEFT JOIN reference_tags t ON t.id=tl.tag_id
           WHERE r.id=$1 AND r.tenant_id=$2 GROUP BY r.id, a.name`, [detailMatch[1], tenantId]);
        if (!r.rows.length) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        // Task 3: BOLA 방어 — 광고주 범위 검증
        const getUser = req.requester;
        if (!canAccessAdvertiser(getUser, r.rows[0].advertiser_id_text)) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        const collections = await pgPool.query(`SELECT c.id, c.name FROM reference_collections c JOIN reference_collection_items ci ON ci.collection_id=c.id WHERE ci.reference_id=$1`, [detailMatch[1]]);
        return sendJson(res, 200, { ...r.rows[0], collections: collections.rows });
      }

      // 수정 (상태/즐겨찾기/광고주/메모/태그)
      if (req.method === 'PATCH' && detailMatch) {
        // Task 3: BOLA 방어 — DB에서 레코드를 불러와 tenant_id와 광고주 범위를 검증합니다.
        const patchCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM references_store WHERE id=$1 AND tenant_id=$2`, [detailMatch[1], tenantId]);
        if (!patchCheck.rows[0]) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        const patchUser = req.requester;
        if (!canAccessAdvertiser(patchUser, patchCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        const body = await readJson(req);
        const sets = []; const params = [detailMatch[1], tenantId];
        const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (body.status !== undefined) set('status', body.status);
        if (body.isFavorite !== undefined) set('is_favorite', !!body.isFavorite);
        if (body.advertiserId !== undefined) {
          // BOLA P0: 변경 대상 advertiser_id도 현재 사용자 범위 안인지 검증합니다.
          // 자기가 접근 가능한 레퍼런스를 다른 광고주 ID로 옮기는 공격을 차단합니다.
          if (!canAccessAdvertiser(patchUser, body.advertiserId || null)) {
            return sendJson(res, 403, { error: '해당 광고주로 레퍼런스를 이동할 권한이 없습니다.' });
          }
          set('advertiser_id', body.advertiserId || null);
        }
        if (body.competitorId !== undefined) set('competitor_id', body.competitorId || null);
        if (body.note !== undefined) set('note', body.note);
        if (body.hookTypes !== undefined) set('hook_types', body.hookTypes || []);
        if (body.lastSeenAt !== undefined) set('last_seen_at', body.lastSeenAt);
        if (!sets.length && !body.tags) return sendJson(res, 400, { error: '변경할 값이 없습니다.' });
        if (sets.length) await pgPool.query(`UPDATE references_store SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND tenant_id = $2`, params);
        if (Array.isArray(body.tags)) {
          await pgPool.query(`DELETE FROM reference_tag_links WHERE reference_id = $1`, [detailMatch[1]]);
          for (const name of body.tags) {
            const t = await pgPool.query(`INSERT INTO reference_tags (tenant_id, name) VALUES ($1,$2) ON CONFLICT (tenant_id, name) DO UPDATE SET name=EXCLUDED.name RETURNING id`, [tenantId, name]);
            await pgPool.query(`INSERT INTO reference_tag_links (reference_id, tag_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [detailMatch[1], t.rows[0].id]);
          }
        }
        return sendJson(res, 200, { ok: true });
      }

      // 삭제
      if (req.method === 'DELETE' && detailMatch) {
        // Task 3: BOLA 방어 — 삭제 전 tenant_id와 광고주 범위를 검증합니다.
        const delCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM references_store WHERE id=$1 AND tenant_id=$2`, [detailMatch[1], tenantId]);
        if (!delCheck.rows[0]) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        const delUser = req.requester;
        if (!canAccessAdvertiser(delUser, delCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        await pgPool.query(`DELETE FROM references_store WHERE id=$1 AND tenant_id=$2`, [detailMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }

      // "이 레퍼런스로 제작" 사용 이력 기록
      const usageMatch = pathname.match(/^\/api\/references\/([^/]+)\/usage$/);
      if (req.method === 'POST' && usageMatch) {
        // BOLA P0: tenant_id + advertiser scope를 검증합니다.
        // reference ID만 알면 다른 tenant의 레퍼런스 상태도 변경 가능한 취약점을 차단합니다.
        const usageCheck = await pgPool.query(
          `SELECT advertiser_id::text AS advertiser_id FROM references_store WHERE id=$1 AND tenant_id=$2`,
          [usageMatch[1], tenantId]
        );
        if (!usageCheck.rows[0]) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        const usageUser = req.requester;
        if (!canAccessAdvertiser(usageUser, usageCheck.rows[0].advertiser_id)) {
          return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        }
        const body = await readJson(req);
        await pgPool.query(`INSERT INTO reference_usage (reference_id, used_for, reference_scope, created_by) VALUES ($1,$2,$3,$4)`,
          [usageMatch[1], body.usedFor || '', body.referenceScope || null, body.createdBy || 'admin']);
        await pgPool.query(`UPDATE references_store SET status='used_in_production', updated_at=now() WHERE id=$1 AND tenant_id=$2 AND status NOT IN ('used_in_production')`, [usageMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }

      // 태그 목록
      if (req.method === 'GET' && pathname === '/api/reference-tags') {
        const r = await pgPool.query(`SELECT id, name FROM reference_tags WHERE tenant_id=$1 ORDER BY name`, [tenantId]);
        return sendJson(res, 200, { tags: r.rows });
      }

      // 컬렉션 CRUD
      if (req.method === 'GET' && pathname === '/api/reference-collections') {
        const collUser = req.requester;
        // BOLA: 광고주 범위에 속하는 컬렉션만 반환합니다.
        let collQuery, collParams;
        if (!collUser.isOwner && Array.isArray(collUser.advertiserIds)) {
          collQuery = `SELECT c.*, count(ci.reference_id) as item_count FROM reference_collections c
           LEFT JOIN reference_collection_items ci ON ci.collection_id=c.id
           WHERE c.tenant_id=$1 AND (c.advertiser_id IS NULL OR c.advertiser_id::text = ANY($2::text[]))
           GROUP BY c.id ORDER BY c.updated_at DESC`;
          collParams = [tenantId, collUser.advertiserIds];
        } else {
          collQuery = `SELECT c.*, count(ci.reference_id) as item_count FROM reference_collections c
           LEFT JOIN reference_collection_items ci ON ci.collection_id=c.id
           WHERE c.tenant_id=$1 GROUP BY c.id ORDER BY c.updated_at DESC`;
          collParams = [tenantId];
        }
        const r = await pgPool.query(collQuery, collParams);
        return sendJson(res, 200, { collections: r.rows });
      }
      if (req.method === 'POST' && pathname === '/api/reference-collections') {
        const body = await readJson(req);
        if (!body.name?.trim()) return sendJson(res, 400, { error: '컬렉션 이름이 필요합니다.' });
        // BOLA: 생성 시 advertiserId가 현재 사용자 범위인지 검증합니다.
        const collCreateUser = req.requester;
        if (body.advertiserId && !canAccessAdvertiser(collCreateUser, body.advertiserId)) {
          return sendJson(res, 403, { error: '해당 광고주에 대한 컬렉션을 생성할 권한이 없습니다.' });
        }
        const r = await pgPool.query(`INSERT INTO reference_collections (tenant_id, advertiser_id, name, description, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [tenantId, body.advertiserId || null, body.name.trim(), body.description || null, body.createdBy || 'admin']);
        return sendJson(res, 201, { id: r.rows[0].id });
      }
      const collectionMatch = pathname.match(/^\/api\/reference-collections\/([^/]+)$/);
      if (req.method === 'PATCH' && collectionMatch) {
        // BOLA: 수정 전 advertiser scope를 검증합니다.
        const collPatchCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM reference_collections WHERE id=$1 AND tenant_id=$2`, [collectionMatch[1], tenantId]);
        if (!collPatchCheck.rows[0]) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, collPatchCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        const body = await readJson(req);
        await pgPool.query(`UPDATE reference_collections SET name=COALESCE($3,name), description=COALESCE($4,description), updated_at=now() WHERE id=$1 AND tenant_id=$2`,
          [collectionMatch[1], tenantId, body.name || null, body.description ?? null]);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'DELETE' && collectionMatch) {
        // BOLA: 삭제 전 advertiser scope를 검증합니다.
        const collDelCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM reference_collections WHERE id=$1 AND tenant_id=$2`, [collectionMatch[1], tenantId]);
        if (!collDelCheck.rows[0]) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, collDelCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        await pgPool.query(`DELETE FROM reference_collections WHERE id=$1 AND tenant_id=$2`, [collectionMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }
      const collectionItemsMatch = pathname.match(/^\/api\/reference-collections\/([^/]+)\/items$/);
      if (req.method === 'POST' && collectionItemsMatch) {
        const body = await readJson(req);
        // BOLA: 컬렉션과 레퍼런스 모두 현재 사용자 범위인지 검증합니다.
        const ciCollCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM reference_collections WHERE id=$1 AND tenant_id=$2`, [collectionItemsMatch[1], tenantId]);
        if (!ciCollCheck.rows[0]) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, ciCollCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        const ciRefCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM references_store WHERE id=$1 AND tenant_id=$2`, [body.referenceId, tenantId]);
        if (!ciRefCheck.rows[0]) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, ciRefCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '레퍼런스를 찾을 수 없습니다.' });
        await pgPool.query(`INSERT INTO reference_collection_items (collection_id, reference_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [collectionItemsMatch[1], body.referenceId]);
        return sendJson(res, 200, { ok: true });
      }
      const collectionItemMatch = pathname.match(/^\/api\/reference-collections\/([^/]+)\/items\/([^/]+)$/);
      if (req.method === 'DELETE' && collectionItemMatch) {
        // BOLA: 컬렉션 advertiser scope를 검증합니다.
        const ciDelCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM reference_collections WHERE id=$1 AND tenant_id=$2`, [collectionItemMatch[1], tenantId]);
        if (!ciDelCheck.rows[0]) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, ciDelCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '컬렉션을 찾을 수 없습니다.' });
        await pgPool.query(`DELETE FROM reference_collection_items WHERE collection_id=$1 AND reference_id=$2`, [collectionItemMatch[1], collectionItemMatch[2]]);
        return sendJson(res, 200, { ok: true });
      }

      // 수집 규칙 CRUD
      if (req.method === 'GET' && pathname === '/api/reference-collection-rules') {
        const rrUser = req.requester;
        // BOLA: 광고주 범위에 속하는 규칙만 반환합니다.
        let rrQuery, rrParams;
        if (!rrUser.isOwner && Array.isArray(rrUser.advertiserIds)) {
          rrQuery = `SELECT rr.*, a.name as advertiser_name FROM reference_collection_rules rr LEFT JOIN advertisers a ON a.id=rr.advertiser_id WHERE rr.tenant_id=$1 AND (rr.advertiser_id IS NULL OR rr.advertiser_id::text = ANY($2::text[])) ORDER BY rr.created_at DESC`;
          rrParams = [tenantId, rrUser.advertiserIds];
        } else {
          rrQuery = `SELECT rr.*, a.name as advertiser_name FROM reference_collection_rules rr LEFT JOIN advertisers a ON a.id=rr.advertiser_id WHERE rr.tenant_id=$1 ORDER BY rr.created_at DESC`;
          rrParams = [tenantId];
        }
        const r = await pgPool.query(rrQuery, rrParams);
        return sendJson(res, 200, { rules: r.rows });
      }
      if (req.method === 'POST' && pathname === '/api/reference-collection-rules') {
        const body = await readJson(req);
        if (!body.name?.trim()) return sendJson(res, 400, { error: '수집 이름이 필요합니다.' });
        // BOLA: 생성 시 advertiserId가 현재 사용자 범위인지 검증합니다.
        const rrCreateUser = req.requester;
        if (body.advertiserId && !canAccessAdvertiser(rrCreateUser, body.advertiserId)) {
          return sendJson(res, 403, { error: '해당 광고주에 대한 수집 규칙을 생성할 권한이 없습니다.' });
        }
        const r = await pgPool.query(
          `INSERT INTO reference_collection_rules (tenant_id, advertiser_id, name, content_kind, platforms, keywords, exclude_keywords, language, country, date_range_days, min_metrics, mode, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [tenantId, body.advertiserId || null, body.name.trim(), body.contentKind || 'BOTH', body.platforms || [], body.keywords || [], body.excludeKeywords || [],
           body.language || null, body.country || null, body.dateRangeDays || 30, JSON.stringify(body.minMetrics || {}), body.mode || 'manual', body.createdBy || 'admin']);
        return sendJson(res, 201, { id: r.rows[0].id });
      }
      const ruleMatch = pathname.match(/^\/api\/reference-collection-rules\/([^/]+)$/);
      if (req.method === 'PATCH' && ruleMatch) {
        // BOLA: 수정 전 advertiser scope를 검증합니다.
        const rrPatchCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM reference_collection_rules WHERE id=$1 AND tenant_id=$2`, [ruleMatch[1], tenantId]);
        if (!rrPatchCheck.rows[0]) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, rrPatchCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        const body = await readJson(req);
        const sets = []; const params = [ruleMatch[1], tenantId];
        const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (body.name !== undefined) set('name', body.name);
        if (body.isActive !== undefined) set('is_active', !!body.isActive);
        if (body.keywords !== undefined) set('keywords', body.keywords);
        if (body.minMetrics !== undefined) set('min_metrics', JSON.stringify(body.minMetrics));
        if (!sets.length) return sendJson(res, 400, { error: '변경할 값이 없습니다.' });
        await pgPool.query(`UPDATE reference_collection_rules SET ${sets.join(', ')}, updated_at=now() WHERE id=$1 AND tenant_id=$2`, params);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'DELETE' && ruleMatch) {
        // BOLA: 삭제 전 advertiser scope를 검증합니다.
        const rrDelCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM reference_collection_rules WHERE id=$1 AND tenant_id=$2`, [ruleMatch[1], tenantId]);
        if (!rrDelCheck.rows[0]) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, rrDelCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        await pgPool.query(`DELETE FROM reference_collection_rules WHERE id=$1 AND tenant_id=$2`, [ruleMatch[1], tenantId]);
        return sendJson(res, 200, { ok: true });
      }
      // 수집 규칙 복제
      const ruleDuplicateMatch = pathname.match(/^\/api\/reference-collection-rules\/([^/]+)\/duplicate$/);
      if (req.method === 'POST' && ruleDuplicateMatch) {
        // BOLA: 복제 전 advertiser scope를 검증합니다.
        const rrDupCheck = await pgPool.query(`SELECT advertiser_id::text AS advertiser_id FROM reference_collection_rules WHERE id=$1 AND tenant_id=$2`, [ruleDuplicateMatch[1], tenantId]);
        if (!rrDupCheck.rows[0]) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        if (!canAccessAdvertiser(req.requester, rrDupCheck.rows[0].advertiser_id)) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        const r = await pgPool.query(
          `INSERT INTO reference_collection_rules (tenant_id, advertiser_id, name, content_kind, platforms, keywords, exclude_keywords, language, country, date_range_days, min_metrics, mode, created_by)
           SELECT tenant_id, advertiser_id, name || ' (복제)', content_kind, platforms, keywords, exclude_keywords, language, country, date_range_days, min_metrics, mode, created_by
           FROM reference_collection_rules WHERE id=$1 AND tenant_id=$2 RETURNING id`, [ruleDuplicateMatch[1], tenantId]);
        if (!r.rows.length) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        return sendJson(res, 201, { id: r.rows[0].id });
      }
      // 규칙을 지금 즉시 1회 실행 (수동 트리거 - 백그라운드 자동 스케줄러는 별도 자동화 단계에서 연결)
      const ruleRunMatch = pathname.match(/^\/api\/reference-collection-rules\/([^/]+)\/run$/);
      if (req.method === 'POST' && ruleRunMatch) {
        const rule = await pgPool.query(`SELECT * FROM reference_collection_rules WHERE id=$1 AND tenant_id=$2`, [ruleRunMatch[1], tenantId]);
        // BOLA: rule 실행 시 advertiser scope를 검증합니다(외부 connector 호출이 있어 위험도 높음).
        if (rule.rows.length && !canAccessAdvertiser(req.requester, rule.rows[0].advertiser_id?.toString() || null)) {
          return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        }
        if (!rule.rows.length) return sendJson(res, 404, { error: '수집 규칙을 찾을 수 없습니다.' });
        const rr = rule.rows[0];
        const results = {};
        for (const key of (rr.platforms?.length ? rr.platforms : Object.keys(REFERENCE_CONNECTORS))) {
          const connector = REFERENCE_CONNECTORS[key];
          if (!connector) continue;
          if (!connector.implemented) { results[key] = { status: 'connector_unimplemented', saved: 0 }; continue; }
          let saved = 0;
          for (const keyword of (rr.keywords?.length ? rr.keywords : [''])) {
            const search = await connector.search({ query: keyword, limit: 25 });
            for (const item of search.items) {
              try {
                await pgPool.query(
                  `INSERT INTO references_store (tenant_id, advertiser_id, reference_type, platform, source_type, external_id, url, canonical_url, title, body, author_name, author_followers, thumbnail_url, media_type, content_type, published_at, views, likes, comments, shares, saves, available_metrics, raw_metadata, created_by)
                   VALUES ($1,$2,$3,$4,'collected',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) ON CONFLICT DO NOTHING`,
                  [tenantId, rr.advertiser_id, connector.referenceType, connector.platform, item.externalId, item.url, item.canonicalUrl, item.title, item.body,
                   item.authorName, item.authorFollowers ?? null, item.thumbnailUrl, item.mediaType, item.contentType, item.publishedAt,
                   item.views ?? null, item.likes ?? null, item.comments ?? null, item.shares ?? null, item.saves ?? null, item.availableMetrics || [],
                   item.rawMetadata ? JSON.stringify(item.rawMetadata) : null, 'rule:' + rr.name]
                );
                saved++;
              } catch { /* 중복 등은 건너뜁니다 */ }
            }
            results[key] = { status: search.status, saved, message: search.message };
          }
        }
        await pgPool.query(`UPDATE reference_collection_rules SET last_collected_at=now(), last_collected_count=$3 WHERE id=$1 AND tenant_id=$2`,
          [ruleRunMatch[1], tenantId, Object.values(results).reduce((a, r) => a + (r.saved || 0), 0)]);
        return sendJson(res, 200, { results });
      }

      return sendJson(res, 404, { error: 'Not found' });
    }

    if (req.method === 'GET' && pathname === '/api/metrics/keywords') {
      const tenantId = await getCurrentTenantId(); const filters = await parseMetricQuery(); if (!filters) return true; const db = (await pgReadDb(tenantId, { ...filters, tables: ['keyword'], aggregateKeywords: true })); const names = advertiserNameMap(db); const source = filterMetricRows(db.keywordDailyMetrics, filters);
      const rows=groupMetrics(source,r=>`${r.advertiserId}|${r.channel}|${r.keywordId||r.keyword}`,r=>({advertiserId:r.advertiserId,advertiserName:names.get(String(r.advertiserId))||String(r.advertiserId),channel:r.channel,campaignId:r.campaignId||'',campaignName:r.campaignName||'',campaignType:r.campaignType||'',adgroupId:r.adgroupId||'',adgroupName:r.adgroupName||'',keywordId:r.keywordId||'',keyword:r.keyword,impressions:0,clicks:0,spend:0,dbCount:0,purchases:0,revenue:0})).sort((a,b)=>b.spend-a.spend);
      // 지금 현재 ON/OFF 상태를 조인합니다(네이버 파워링크 키워드만 지원됩니다).
      const kwStatusRows = pgPool ? (await pgPool.query(`SELECT advertiser_id, channel, entity_id, status FROM ad_entity_status WHERE tenant_id=$1 AND entity_type='keyword'`, [tenantId])).rows : [];
      const kwStatusMap = new Map(kwStatusRows.map(s => [`${s.advertiser_id}|${s.channel}|${s.entity_id}`, s.status]));
      for (const row of rows) row.status = kwStatusMap.get(`${row.advertiserId}|${row.channel}|${row.keywordId}`) || 'unknown';
      const connectedKeywordChannels = [...new Set(metricConnectionStatus(db, filters).filter(x=>KEYWORD_CAPABLE_CHANNELS.includes(x.channel)&&x.status==='connected').map(x=>x.channel))];
      // (2026-09) 예전엔 여기에 dailyRows(키워드 × 날짜 단위 원본, 90일이면 키워드 2,000개
      // 기준 최대 18만 행)까지 같이 내려줬는데, 이 화면 어디서도 실제로 쓰지 않는 완전히
      // 낭비되는 데이터였습니다. 90일 이상 조회 시 심하게 느려지고 렉 걸리던 원인 중
      // 가장 큰 부분이라 제거했습니다 - rows(키워드별로 이미 합산된 값)만으로 충분합니다.
      return sendJson(res, 200, { rows, connectedKeywordChannels, keywordCapableChannels:KEYWORD_CAPABLE_CHANNELS, meta:metricMeta(db,filters) });
    }
    if (req.method === 'GET' && pathname === '/api/metrics/funnel') {
      const tenantId = await getCurrentTenantId(); const filters=await parseMetricQuery(); if(!filters)return true; const db=(await pgReadDb(tenantId, { ...filters, tables: ['daily'] })); const source=filterMetricRows(db.dailyMetrics,filters);
      const rows=groupMetrics(source,r=>r.channel,r=>({channel:r.channel,impressions:0,clicks:0,spend:0,dbCount:0,purchases:0,revenue:0})).sort((a,b)=>b.spend-a.spend);
      return sendJson(res,200,{rows,meta:metricMeta(db,filters)});
    }
    if (req.method === 'GET' && pathname === '/api/metrics/status') {
      const tenantId = await getCurrentTenantId(); const filters=await parseMetricQuery(); if(!filters)return true; const db=(await pgReadDb(tenantId, { ...filters, tables: [] })); return sendJson(res,200,{rows:metricConnectionStatus(db,filters),meta:metricMeta(db,filters)});
    }
    if (req.method === 'GET' && pathname === '/api/integrations/sync-validation') {
      const tenantId = await getCurrentTenantId(); const filters=await parseMetricQuery(); if(!filters)return true; const db=(await pgReadDb(tenantId, { ...filters, tables: ['validation'] })); let rows=db.syncValidationLogs||[];
      const totalBeforeFilter = rows.length;
      {const svScope=aiActionAdvertiserScope(req.requester);if(svScope!==null)rows=rows.filter(r=>inAdvertiserScope(svScope,r.advertiserId));}if(filters.advertiserId)rows=rows.filter(r=>String(r.advertiserId)===filters.advertiserId);if(filters.channels.length)rows=rows.filter(r=>filters.channels.includes(String(r.channel)));
      const limit=Math.min(200,Math.max(1,Number(filters.query.get('limit')||50)));
      console.log(`[Sync 검증 로그 조회] tenantId=${tenantId}, DB에 ${totalBeforeFilter}건 → 필터 후 ${rows.length}건 (advertiserId=${filters.advertiserId||'전체'}, channels=${filters.channels.join(',')||'전체'})`);
      const names=advertiserNameMap(db);return sendJson(res,200,{rows:rows.slice(0,limit).map(r=>({...r,advertiserName:names.get(String(r.advertiserId))||String(r.advertiserId)}))});
    }
    // 진단 전용: 네이버 '전환 유형별 상세' 리포트(AD_CONVERSION_DETAIL)를 실제로 한 번 요청해서
    // 실제 응답 컬럼 구조를 로그로 확인합니다. 저장은 전혀 하지 않아 위험이 없고, 매 동기화마다
    // 자동 실행되지 않고 이 버튼을 눌렀을 때만 실행됩니다(보고서 생성은 시간이 걸릴 수 있음).
    // ── 카페24 연결 테스트 ────────────────────────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/integrations/cafe24/test') {
      const body = await readJson(req);
      const mallId = cleanText(body.mallId || '', 80);
      const clientId = cleanText(body.clientId || '', 200);
      const clientSecret = cleanText(body.clientSecret || '', 200);
      if (!mallId || !clientId || !clientSecret) return sendJson(res, 400, { error: '쇼핑몰 ID·Client ID·Secret이 필요합니다.' });
      try {
        const info = await cafe24TestConnection(mallId, clientId, clientSecret);
        return sendJson(res, 200, { ok: true, ...info });
      } catch (e) { return sendJson(res, 502, { error: e?.message || '카페24 연결에 실패했습니다.' }); }
    }

    // ── 카페24 데이터 동기화 ─────────────────────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/integrations/sync-cafe24') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const body = await readJson(req);
      const advertiserId = cleanText(body.advertiserId || '', 120);
      if (!advertiserId || !canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '광고주 접근 권한이 없습니다.' });
      const acc = await pgGetMediaAccountForSync(tenantId, advertiserId, 'cafe24');
      // pgGetMediaAccountForSync는 이미 복호화된 api_key, secret_key를 반환합니다.
      if (!acc || !acc.account_id || !acc.api_key || !acc.secret_key) return sendJson(res, 400, { error: '카페24 계정이 연결되지 않았습니다.' });
      const rawMallId = acc.account_id;
      // SSRF 방지: mallId는 영문 소문자·숫자·하이픈만 허용합니다.
      if (!/^[a-z0-9-]{1,40}$/.test(rawMallId)) return sendJson(res, 400, { error: '유효하지 않은 쇼핑몰 ID입니다.' });
      const mallId = rawMallId;
      // 완성된 URL 호스트 검증
      const expectedHost = `${mallId}.cafe24api.com`;
      const clientId = acc.api_key;
      const clientSecret = acc.secret_key;
      const days = Math.min(Number(body.days) || 90, 730);
      const until = new Date().toISOString().slice(0, 10);
      const sinceDate = new Date(); sinceDate.setDate(sinceDate.getDate() - days);
      const since = sinceDate.toISOString().slice(0, 10);
      try {
        const rows = await cafe24FetchDailyOrders(mallId, clientId, clientSecret, since, until);
        if (rows.length) {
          await pgPool.query(
            `INSERT INTO daily_metrics (tenant_id, advertiser_id, channel, date, impressions, clicks, spend, db_count, purchases, revenue, add_to_cart, complete_registration, initiate_checkout, unconfirmed_count)
             SELECT $1,$2,'cafe24',d,0,0,0,0,pur,rev,0,0,0,0
             FROM UNNEST($3::date[],$4::bigint[],$5::numeric[]) AS t(d,pur,rev)
             ON CONFLICT (advertiser_id, channel, date) DO UPDATE SET
               purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue, updated_at=now()`,
            [tenantId, advertiserId, rows.map(r=>r.date), rows.map(r=>r.purchases), rows.map(r=>r.revenue)]
          );
        }
        await pgPool.query(`UPDATE media_accounts SET last_synced_at=now(), last_row_count=$1, last_sync_error=NULL, status='connected' WHERE tenant_id=$2 AND advertiser_id=$3 AND channel='cafe24'`, [rows.length, tenantId, advertiserId]);
        return sendJson(res, 200, { ok: true, days, rowCount: rows.length, since, until });
      } catch (e) {
        await pgPool.query(`UPDATE media_accounts SET last_sync_error=$1 WHERE tenant_id=$2 AND advertiser_id=$3 AND channel='cafe24'`, [e?.message||'동기화 실패', tenantId, advertiserId]).catch(()=>{});
        return sendJson(res, 502, { error: e?.message || '카페24 동기화에 실패했습니다.' });
      }
    }

    // ── 네이버 스마트스토어 연결 테스트 ─────────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/integrations/naver-store/test') {
      const body = await readJson(req);
      const clientId = cleanText(body.clientId || '', 200);
      const clientSecret = cleanText(body.clientSecret || '', 200);
      if (!clientId || !clientSecret) return sendJson(res, 400, { error: 'Application ID와 Secret Key가 필요합니다.' });
      try {
        const info = await naverStoreTestConnection(clientId, clientSecret);
        return sendJson(res, 200, { ok: true, ...info });
      } catch (e) { return sendJson(res, 502, { error: e?.message || '네이버 스마트스토어 연결에 실패했습니다.' }); }
    }

    // ── 네이버 스마트스토어 데이터 동기화 ───────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/integrations/sync-naver-store') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const body = await readJson(req);
      const advertiserId = cleanText(body.advertiserId || '', 120);
      if (!advertiserId || !canAccessAdvertiser(requester, advertiserId)) return sendJson(res, 403, { error: '광고주 접근 권한이 없습니다.' });
      const acc = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver_store');
      // pgGetMediaAccountForSync는 이미 복호화된 api_key, secret_key를 반환합니다.
      if (!acc || !acc.api_key || !acc.secret_key) return sendJson(res, 400, { error: '네이버 스마트스토어 계정이 연결되지 않았습니다.' });
      const clientId = acc.api_key;
      const clientSecret = acc.secret_key;
      const days = Math.min(Number(body.days) || 90, 730);
      const until = new Date().toISOString().slice(0, 10);
      const sinceDate = new Date(); sinceDate.setDate(sinceDate.getDate() - days);
      const since = sinceDate.toISOString().slice(0, 10);
      try {
        const rows = await naverStoreFetchDailyStats(clientId, clientSecret, since, until);
        if (rows.length) {
          await pgPool.query(
            `INSERT INTO daily_metrics (tenant_id, advertiser_id, channel, date, impressions, clicks, spend, db_count, purchases, revenue, add_to_cart, complete_registration, initiate_checkout, unconfirmed_count)
             SELECT $1,$2,'naver_store',d,0,0,0,0,pur,rev,0,0,0,0
             FROM UNNEST($3::date[],$4::bigint[],$5::numeric[]) AS t(d,pur,rev)
             ON CONFLICT (advertiser_id, channel, date) DO UPDATE SET
               purchases=EXCLUDED.purchases, revenue=EXCLUDED.revenue, updated_at=now()`,
            [tenantId, advertiserId, rows.map(r=>r.date), rows.map(r=>r.purchases), rows.map(r=>r.revenue)]
          );
        }
        await pgPool.query(`UPDATE media_accounts SET last_synced_at=now(), last_row_count=$1, last_sync_error=NULL, status='connected' WHERE tenant_id=$2 AND advertiser_id=$3 AND channel='naver_store'`, [rows.length, tenantId, advertiserId]);
        return sendJson(res, 200, { ok: true, days, rowCount: rows.length, since, until });
      } catch (e) {
        await pgPool.query(`UPDATE media_accounts SET last_sync_error=$1 WHERE tenant_id=$2 AND advertiser_id=$3 AND channel='naver_store'`, [e?.message||'동기화 실패', tenantId, advertiserId]).catch(()=>{});
        return sendJson(res, 502, { error: e?.message || '네이버 스마트스토어 동기화에 실패했습니다.' });
      }
    }

    if (req.method === 'POST' && pathname === '/api/integrations/naver-conversion-report-probe') {
      const body = await readJson(req);
      const advertiserId = cleanText(body.advertiserId || '', 120);
      if (!canAccessAdvertiser(req.requester, advertiserId || null)) return sendJson(res, 404, { error: '찾을 수 없습니다.' });
      const tenantId = await getCurrentTenantId();
      const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver');
      if (!account || account.status !== 'connected' || !account.api_key) return sendJson(res, 400, { error: '네이버 계정이 연결되어 있지 않습니다.' });
      const credentials = { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
      const until = new Date().toISOString().slice(0, 10);
      const sinceDate = new Date(); sinceDate.setDate(sinceDate.getDate() - 6);
      const since = sinceDate.toISOString().slice(0, 10);
      try {
        const rows = await naverFetchDailyMetricsViaReport(credentials, since, until, { probeOnly: true });
        return sendJson(res, 200, { ok: true, message: '리포트를 요청했습니다. Railway 로그의 [naver-report-sample]을 확인하세요.', sampleRowCount: rows.length });
      } catch (error) {
        return sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
      }
    }


    if (req.method === 'GET' && pathname === '/api/daily-metrics') {
      const tenantId = await getCurrentTenantId(); const filters=await parseMetricQuery(); if(!filters)return true;const db=(await pgReadDb(tenantId, { ...filters, tables: ['daily'] }));const rows=decorateRows(filterMetricRows(db.dailyMetrics,filters),db).sort((a,b)=>String(a.date).localeCompare(String(b.date)));return sendJson(res,200,{rows,meta:metricMeta(db,filters)});
    }
    if (req.method === 'GET' && pathname === '/api/creative-metrics') {
      const tenantId = await getCurrentTenantId(); const filters=await parseMetricQuery(); if(!filters)return true;const db=(await pgReadDb(tenantId, { ...filters, tables: ['creative'] }));const names=advertiserNameMap(db);const source=filterMetricRows(db.creativeDailyMetrics,filters);const grouped=new Map();
      // 일별 CTR 추이를 계산하기 위한 날짜별 데이터 맵
      const dailyData=new Map();
      for(const row of source){const key=`${row.advertiserId}|${row.channel}|${row.adId}`;const cur=grouped.get(key)||{advertiserId:row.advertiserId,advertiserName:names.get(String(row.advertiserId))||String(row.advertiserId),channel:row.channel,campaignId:row.campaignId||'',campaignName:row.campaignName||'',campaignType:row.campaignType||'',adgroupId:row.adgroupId||'',adgroupName:row.adgroupName||'',adId:row.adId,adName:row.adName,thumbnailUrl:row.thumbnailUrl||null,mediaType:row.mediaType||null,carouselImages:row.carouselImages||null,title:row.title||'',body:row.body||'',description:row.description||'',cta:row.cta||'',impressions:0,clicks:0,spend:0,dbCount:0,purchases:0,addToCart:0,completeRegistration:0,initiateCheckout:0,revenue:0};cur.impressions+=metricNumber(row.impressions);cur.clicks+=metricNumber(row.clicks);cur.spend+=metricNumber(row.spend);cur.dbCount+=metricNumber(row.dbCount);cur.purchases+=metricNumber(row.purchases);cur.addToCart+=metricNumber(row.addToCart);cur.completeRegistration+=metricNumber(row.completeRegistration);cur.initiateCheckout+=metricNumber(row.initiateCheckout);cur.revenue+=metricNumber(row.revenue);grouped.set(key,cur);
        // 일별 데이터 누적 (CTR 추이용)
        if(!dailyData.has(key))dailyData.set(key,new Map());
        const dayMap=dailyData.get(key);const date=String(row.date||'').slice(0,10);
        if(date){const existing=dayMap.get(date)||{impressions:0,clicks:0,spend:0};existing.impressions+=metricNumber(row.impressions);existing.clicks+=metricNumber(row.clicks);existing.spend+=metricNumber(row.spend);dayMap.set(date,existing);}
      }
      // 일별 CTR 배열을 날짜순으로 정렬해 trend 필드에 추가합니다.
      const rows=Array.from(grouped.values()).map(cur=>{
        const dayMap=dailyData.get(`${cur.advertiserId}|${cur.channel}|${cur.adId}`);
        const trend=dayMap?[...dayMap.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,v])=>v.impressions>0?parseFloat((v.clicks/v.impressions*100).toFixed(3)):0):[];
        const spendTrend=dayMap?[...dayMap.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,v])=>v.spend):[];
        return {...withDerived(cur),trend,spendTrend,days:trend.length};
      }).sort((a,b)=>b.spend-a.spend);
      return sendJson(res,200,{rows,meta:metricMeta(db,filters)});
    }
    if (req.method === 'GET' && pathname === '/api/keyword-metrics') {
      const tenantId = await getCurrentTenantId(); const filters=await parseMetricQuery(); if(!filters)return true;const db=(await pgReadDb(tenantId, { ...filters, tables: ['keyword'] }));const source=filterMetricRows(db.keywordDailyMetrics,filters);const names=advertiserNameMap(db);const rows=groupMetrics(source,r=>`${r.advertiserId}|${r.channel}|${r.keywordId||r.keyword}`,r=>({advertiserId:r.advertiserId,advertiserName:names.get(String(r.advertiserId))||String(r.advertiserId),channel:r.channel,campaignId:r.campaignId||'',campaignName:r.campaignName||'',campaignType:r.campaignType||'',adgroupId:r.adgroupId||'',adgroupName:r.adgroupName||'',keywordId:r.keywordId||'',keyword:r.keyword,impressions:0,clicks:0,spend:0,dbCount:0,purchases:0,revenue:0})).sort((a,b)=>b.spend-a.spend);const connectedKeywordChannels=[...new Set(metricConnectionStatus(db,filters).filter(x=>KEYWORD_CAPABLE_CHANNELS.includes(x.channel)&&x.status==='connected').map(x=>x.channel))];return sendJson(res,200,{rows,connectedKeywordChannels,keywordCapableChannels:KEYWORD_CAPABLE_CHANNELS,meta:metricMeta(db,filters)});
    }

    // ---- 캠페인 관리 / 전환 퍼널 (ApiAdControlRepository가 호출) --------------------------
    if (req.method === 'GET' && pathname === '/api/campaigns') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const advRes = requester.isOwner || !requester.advertiserIds
        ? await pgPool.query(`SELECT id, name FROM advertisers WHERE tenant_id = $1`, [tenantId])
        : await pgPool.query(`SELECT id, name FROM advertisers WHERE tenant_id = $1 AND id::text = ANY($2::text[])`, [tenantId, requester.advertiserIds]);
      const scopedAdvertiserIds = new Set(advRes.rows.map(a => a.id));
      // status=active면 꺼진(OFF) 캠페인은 빼고 돌려줍니다. 화면은 기본으로 운영 중만 보고, "꺼진 캠페인 보기"를 누를 때만 status=all로 다시 부릅니다.
      const campaignsQuery = new URL(req.url, 'http://x').searchParams;
      const activeOnly = campaignsQuery.get('status') === 'active';
      // withFailures=1이면 { rows, failures }로 돌려줍니다. 계정 하나에서 매체 조회가 실패해도 목록은 계속 보여주되,
      // 어떤 계정이 왜 빠졌는지 화면에 알려줍니다(예전엔 조용히 버려서 "캠페인 0개"로만 보였습니다).
      const withFailures = campaignsQuery.get('withFailures') === '1';
      const metaAccRes = await pgPool.query(`SELECT advertiser_id, account_id, extra_account_ids FROM media_accounts WHERE tenant_id=$1 AND channel='meta' AND status='connected'`, [tenantId]);
      const naverAccRes = await pgPool.query(`SELECT advertiser_id, account_id, api_key_encrypted, secret_key_encrypted FROM media_accounts WHERE tenant_id=$1 AND channel='naver' AND status='connected'`, [tenantId]);
      const advNameMap = new Map(advRes.rows.map(a => [a.id, a.name]));
      // 매체 4곳을 동시에, 한 매체 안에서도 계정 몇 개씩 동시에 불러옵니다(lib/campaignList.mjs).
      // 예전에는 계정을 하나씩 차례로 불러와, 연결 계정이 늘수록 화면이 그만큼 느려졌습니다.
      const metaTask = (async () => {
      const failures = [];
      // 서버에 매체 토큰이 없으면 그 매체 계정 전부가 조용히 빠졌습니다 - 계정마다 이유를 남깁니다.
      if (!metaConfigured()) {
        for (const acc of metaAccRes.rows) if (scopedAdvertiserIds.has(acc.advertiser_id)) failures.push({ label: `${advNameMap.get(acc.advertiser_id) || acc.advertiser_id} Meta`, error: '서버에 META_ACCESS_TOKEN이 설정돼 있지 않습니다.' });
      }
      if (!metaConfigured()) return { campaigns: [], failures, attempted: [] };
      // 계정 이름표는 한 번만 미리 받아 둡니다(동시에 여러 번 부르지 않도록).
      if (metaAccRes.rows.some(acc => scopedAdvertiserIds.has(acc.advertiser_id) && accountIdsOfRow(acc).length > 1)) await metaAccountNameMap();
      {
        return collectCampaignParts(metaAccRes.rows, CAMPAIGN_LIST_CONCURRENCY.meta, async (acc, { campaigns, failures, attempted }) => {
          if (!scopedAdvertiserIds.has(acc.advertiser_id)) return;
          if (!acc.account_id) { failures.push({ label: `${advNameMap.get(acc.advertiser_id) || acc.advertiser_id} Meta`, error: '연결된 광고계정 ID가 비어 있습니다.' }); return; }
          // 광고계정이 여러 개인 광고주는 계정마다 캠페인을 불러오고, 계정 이름(끝 4자리)을 붙여 구분합니다.
          const metaIds = accountIdsOfRow(acc);
          const multiple = metaIds.length > 1;
          const names = multiple ? await metaAccountNameMap() : null;
          for (const metaAccountId of metaIds) {
          const label = metaAccountLabel({ advertiserName: advNameMap.get(acc.advertiser_id) || acc.advertiser_id, accountId: metaAccountId, accountName: names?.get(bareMetaAccountId(metaAccountId)), multiple });
          try {
            const campaignRows = await metaListCampaigns(metaAccountId, { activeOnly });
            attempted.push({ advertiserId: acc.advertiser_id, channel: 'meta', ok: true, count: campaignRows.length });
            // 캠페인 행만 반환합니다. 광고세트는 ▶ 펼치기 시 /api/campaigns/adgroups로 별도 로드합니다.
            for (const c of campaignRows) {
              // 캠페인 예산(CBO)이 없으면 예산은 광고세트마다 따로 있습니다(ABO) - 이때는 캠페인 예산 수정을 막고 세트에서 수정합니다.
              const hasCampaignBudget = Number(c.daily_budget || c.lifetime_budget || 0) > 0;
              campaigns.push({
                id: c.id, advertiserId: acc.advertiser_id, platform: 'meta', name: c.name,
                adgroupName: null, level: 'campaign',
                accountName: multiple ? label : `${advNameMap.get(acc.advertiser_id) || ''} Meta`,
                adAccountId: bareMetaAccountId(metaAccountId),
                budget: Number(c.daily_budget || c.lifetime_budget || 0),
                budgetType: c.daily_budget ? 'daily' : 'total',
                budgetLevel: hasCampaignBudget ? 'campaign' : 'adset',
                startAt: c.start_time || '', endAt: c.stop_time,
                status: metaCampaignStatus(c.effective_status || c.status),
                lastSyncedAt: new Date().toISOString(),
                capability: { upload: false, toggle: true, schedule: true, budgetEdit: hasCampaignBudget },
              });
            }
          } catch (error) {
            // 한 광고주에서 실패해도 나머지는 계속 보여줍니다.
            attempted.push({ advertiserId: acc.advertiser_id, channel: 'meta', ok: false, count: 0 });
            failures.push(campaignLoadFailure(label, error));
            console.error(`[campaigns] Meta 캠페인 조회 실패 (${advNameMap.get(acc.advertiser_id) || acc.advertiser_id}, ${metaAccountId}):`, error?.message || error);
          }
          }
        });
      }
      })();
      const naverTask = collectCampaignParts(naverAccRes.rows, CAMPAIGN_LIST_CONCURRENCY.naver, async (acc, { campaigns, failures, attempted }) => {
        if (!scopedAdvertiserIds.has(acc.advertiser_id)) return;
        const apiKey = decryptSecret(acc.api_key_encrypted), secretKey = decryptSecret(acc.secret_key_encrypted);
        if (!apiKey || !secretKey) { failures.push({ label: `${advNameMap.get(acc.advertiser_id) || acc.advertiser_id} 네이버`, error: 'API Key/Secret Key가 저장돼 있지 않습니다.' }); return; }
        try {
          const credentials = { customerId: acc.account_id, apiKey, secretKey };
          const rows = await naverFetchCampaigns(credentials);
          attempted.push({ advertiserId: acc.advertiser_id, channel: 'naver', ok: true, count: rows.length });
          for (const c of rows) {
            campaigns.push({
              id: c.nccCampaignId, advertiserId: acc.advertiser_id, platform: 'naver', name: c.name,
              adgroupName: null, // 캠페인 레벨 - 광고그룹은 펼치기로 로드
              accountName: `${advNameMap.get(acc.advertiser_id) || ''} 네이버`, budget: Number(c.dailyBudget || 0),
              budgetType: c.useDailyBudget === false ? 'total' : 'daily',
              startAt: c.regTm || '', endAt: undefined,
              status: c.userLock || String(c.status || '').includes('PAUSE') ? 'off' : (c.status === 'ELIGIBLE' ? 'on' : 'review'),
              lastSyncedAt: new Date().toISOString(),
              campaignType: naverCampaignTypeKo(c.campaignTp),
              level: 'campaign',
              capability: { upload: false, toggle: true, schedule: true, budgetEdit: true },
            });
          }
        } catch (error) {
          // 한 광고주에서 실패해도 나머지는 계속 보여줍니다.
          attempted.push({ advertiserId: acc.advertiser_id, channel: 'naver', ok: false, count: 0 });
          failures.push(campaignLoadFailure(`${advNameMap.get(acc.advertiser_id) || acc.advertiser_id} 네이버`, error));
          console.error(`[campaigns] 네이버 캠페인 조회 실패 (${advNameMap.get(acc.advertiser_id) || acc.advertiser_id}):`, error?.message || error);
        }
      });
      const googleTask = (async () => {
      const failures = [];
      // 구글 광고: 연결된 고객 ID마다 GAQL 한 번으로 캠페인·예산·상태만 가져옵니다(Neon DB는 읽지 않음).
      if (!googleAdsConfigured()) {
        const googleAccRes = await pgPool.query(`SELECT advertiser_id FROM media_accounts WHERE tenant_id=$1 AND channel='google' AND status='connected'`, [tenantId]);
        for (const acc of googleAccRes.rows) if (scopedAdvertiserIds.has(acc.advertiser_id)) failures.push({ label: `${advNameMap.get(acc.advertiser_id) || acc.advertiser_id} Google`, error: '서버에 구글 광고 API 설정이 없습니다.' });
      }
      if (!googleAdsConfigured()) return { campaigns: [], failures, attempted: [] };
      {
        const googleAccRes = await pgPool.query(`SELECT advertiser_id, account_id FROM media_accounts WHERE tenant_id=$1 AND channel='google' AND status='connected'`, [tenantId]);
        // 접근 토큰을 먼저 한 번 받아 둡니다. 실패하면 아래에서 계정마다 이유가 남습니다.
        if (googleAccRes.rows.length) await googleAdsAccessToken().catch(() => {});
        return collectCampaignParts(googleAccRes.rows, CAMPAIGN_LIST_CONCURRENCY.google, async (acc, { campaigns, failures, attempted }) => {
          if (!acc.account_id || !scopedAdvertiserIds.has(acc.advertiser_id)) return;
          try {
            const customerId = normalizeGoogleCustomerId(acc.account_id);
            const rows = await googleAdsListCampaigns(customerId, { activeOnly });
            attempted.push({ advertiserId: acc.advertiser_id, channel: 'google', ok: true, count: rows.length });
            for (const c of rows) {
              if (!c.id) continue;
              campaigns.push({
                id: c.id, advertiserId: acc.advertiser_id, platform: 'google', name: c.name,
                adgroupName: null, level: 'campaign',
                accountName: `${advNameMap.get(acc.advertiser_id) || ''} Google`,
                budget: c.budget, budgetType: 'daily', budgetLevel: 'campaign', sharedBudget: c.sharedBudget,
                startAt: '', endAt: undefined,
                status: c.status === 'ENABLED' ? 'on' : c.status === 'PAUSED' ? 'off' : 'review',
                lastSyncedAt: new Date().toISOString(),
                campaignType: googleCampaignTypeKo(c.channelType),
                capability: { upload: false, toggle: true, schedule: true, budgetEdit: !c.sharedBudget },
              });
            }
          } catch (error) {
            attempted.push({ advertiserId: acc.advertiser_id, channel: 'google', ok: false, count: 0 });
            failures.push(campaignLoadFailure(`${advNameMap.get(acc.advertiser_id) || acc.advertiser_id} Google`, error));
            console.error('[campaigns] 구글 캠페인 조회 실패:', error?.message || error);
          }
        });
      }
      })();
      // 카카오모먼트: 하우투엠 카카오 비즈니스 로그인 토큰 하나로 광고주마다 연결된 광고계정의 캠페인을 불러옵니다.
      // 목록 API에는 예산이 없어 예산 수정은 막고, 켜기·끄기·예약만 엽니다.
      const kakaoTask = (async () => {
        const campaigns = [], failures = [], attempted = [];
        const kakaoAccRes = await pgPool.query(`SELECT advertiser_id, account_id FROM media_accounts WHERE tenant_id=$1 AND channel='kakao' AND status='connected'`, [tenantId]);
        const kakaoAccs = kakaoAccRes.rows.filter(acc => acc.account_id && scopedAdvertiserIds.has(acc.advertiser_id));
        let kakaoToken = null, kakaoTokenError = null;
        if (kakaoAccs.length) {
          if (!kakaoMomentConfigured()) kakaoTokenError = '서버에 KAKAO_REST_API_KEY가 설정돼 있지 않습니다.';
          else kakaoToken = await getKakaoMomentToken(tenantId).catch(error => { kakaoTokenError = error?.message || String(error); return null; });
        }
        for (const acc of kakaoAccs) {
          const label = `${advNameMap.get(acc.advertiser_id) || acc.advertiser_id} 카카오`;
          if (!kakaoToken) { failures.push({ label, error: kakaoTokenError || '카카오 비즈니스 로그인이 필요합니다.' }); continue; }
          try {
            const adAccountId = normalizeKakaoAdAccountId(acc.account_id);
            if (!adAccountId) throw new Error('카카오 광고계정 ID가 올바르지 않습니다(숫자만).');
            let rows = await kakaoMomentListCampaigns(kakaoToken, adAccountId, { activeOnly });
            // 카카오는 기간이 끝난 옛 캠페인(2024년 채널 도달 등)도 켜짐(ON)으로 남아 있어 "운영 중" 목록이 지저분했습니다.
            // 운영 중만 볼 때는 최근 30일 안에 노출·비용이 있었던 캠페인만 보여줍니다(나머지는 "꺼진 캠페인도 보기"에서).
            if (activeOnly) {
              const recent = await pgPool.query(
                `SELECT DISTINCT campaign_id FROM campaign_daily_metrics WHERE advertiser_id=$1 AND channel='kakao' AND date >= (now() AT TIME ZONE 'Asia/Seoul')::date - 30 AND (spend > 0 OR impressions > 0)`,
                [acc.advertiser_id]).catch(() => ({ rows: [] }));
              const recentIds = new Set(recent.rows.map(r => String(r.campaign_id)));
              rows = rows.filter(c => recentIds.has(String(c.id)));
            }
            attempted.push({ advertiserId: acc.advertiser_id, channel: 'kakao', ok: true, count: rows.length });
            // 메시지광고는 캠페인이 아니지만 목록에서 메시지별로 보이게 넣습니다(성과는 msg:번호 줄과 연결, 켜기·끄기 없음).
            const msgRes = await pgPool.query(
              `SELECT message_ad_id, name, status, send_at, to_char(send_date, 'YYYY-MM-DD') AS send_date FROM kakao_message_ads
                WHERE advertiser_id=$1 AND send_date >= (now() AT TIME ZONE 'Asia/Seoul')::date - $2::int ORDER BY send_date DESC LIMIT 100`,
              [acc.advertiser_id, activeOnly ? 7 : 31]).catch(() => ({ rows: [] }));
            for (const m of msgRes.rows) {
              campaigns.push({
                id: kakaoMessageCampaignId(m.message_ad_id), advertiserId: acc.advertiser_id, platform: 'kakao', name: `${KAKAO_MESSAGE_ROW_PREFIX}: ${m.name || m.message_ad_id}`,
                adgroupName: null, level: 'campaign', campaignType: '메시지', isMessage: true,
                accountName: `${advNameMap.get(acc.advertiser_id) || ''} 카카오`, adAccountId: String(acc.account_id),
                budget: 0, budgetType: 'daily', startAt: m.send_at || m.send_date || '', endAt: undefined,
                // 발송 예정·발송 중은 켜짐, 발송이 끝난 메시지는 꺼짐으로 보이지만 운영 중 목록에서 최근 7일치는 남깁니다.
                status: ['READY', 'SENDING'].includes(String(m.status)) ? 'on' : 'off',
                lastSyncedAt: new Date().toISOString(),
                capability: { upload: false, toggle: false, schedule: false, budgetEdit: false },
              });
            }
            for (const c of rows) {
              campaigns.push({
                id: String(c.id), advertiserId: acc.advertiser_id, platform: 'kakao', name: c.name || `캠페인 ${c.id}`,
                adgroupName: null, level: 'campaign',
                accountName: `${advNameMap.get(acc.advertiser_id) || ''} 카카오`,
                adAccountId: String(acc.account_id),
                budget: 0, budgetType: 'daily',
                startAt: '', endAt: undefined,
                status: kakaoCampaignListStatus(c),
                lastSyncedAt: new Date().toISOString(),
                capability: { upload: false, toggle: true, schedule: true, budgetEdit: false },
              });
            }
          } catch (error) {
            attempted.push({ advertiserId: acc.advertiser_id, channel: 'kakao', ok: false, count: 0 });
            failures.push(campaignLoadFailure(label, error));
            console.error(`[campaigns] 카카오 캠페인 조회 실패 (${label}):`, error?.message || error);
          }
        }
        return { campaigns, failures, attempted };
      })();
      const { campaigns, failures, attempted } = mergeCampaignParts(await Promise.all([metaTask, naverTask, googleTask, kakaoTask]));
      // 같은 광고계정이 광고주 두 곳에 연결돼 있으면 같은 캠페인이 두 번 나옵니다 - 한 번만 남기되,
      // 다른 광고주 ID도 sharedAdvertiserIds로 함께 넘겨 어느 광고주로 걸러 봐도 보이게 합니다.
      const uniqueCampaigns = dedupeCampaignsAcrossAdvertisers(campaigns);
      const resultRows = activeOnly ? uniqueCampaigns.filter(c => c.status !== 'off' || c.isMessage) : uniqueCampaigns;
      if (!withFailures) return sendJson(res, 200, resultRows);
      // 캠페인이 0개인 광고주는 왜 빠졌는지 알려줍니다(작업공간·상태·매체가 달라 조회 대상에서 빠진 연결 포함).
      let notices = [];
      try {
        const attemptedIds = new Set(attempted.map(a => String(a.advertiserId)));
        const shownIds = new Set(campaigns.map(c => String(c.advertiserId)));
        const missingIds = advRes.rows.map(a => String(a.id)).filter(id => !attemptedIds.has(id) && !shownIds.has(id));
        const accountRows = missingIds.length
          ? (await pgPool.query(
              `SELECT advertiser_id, channel, status, (tenant_id = $1) AS same_tenant, (account_id IS NOT NULL AND account_id <> '') AS has_account_id
                 FROM media_accounts WHERE advertiser_id::text = ANY($2::text[])`, [tenantId, missingIds])).rows
          : [];
        notices = explainEmptyCampaignAdvertisers({ attempted, scopedAdvertisers: advRes.rows, accountRows, campaignAdvertiserIds: [...shownIds] });
      } catch (error) {
        console.error('[campaigns] 0개 원인 확인 실패:', error?.message || error);
      }
      return sendJson(res, 200, { rows: resultRows, failures, notices });
    }

    // ── AI 추천: 선택 기간 성과를 보고 OFF 후보 목록을 돌려줍니다(아무것도 바꾸지 않음) ──────
    // 화면에서 항목마다 "OFF 해줘"를 누르면 기존 PUT /api/campaigns로 그 대상만 끕니다.
    if (req.method === 'POST' && pathname === '/api/campaigns/ai-recommend') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
      const body = await readJson(req);
      const PLATFORM_KO = { meta: '메타', naver: '네이버', google: '구글' };
      const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
      const raw = (Array.isArray(body.campaigns) ? body.campaigns : []).slice(0, 600)
        .map(c => ({
          id: cleanText(c?.id || '', 120), name: cleanText(c?.name || '', 200), platform: cleanText(c?.platform || '', 20),
          targetType: ['adset', 'creative'].includes(c?.targetType) ? c.targetType : 'campaign', parentName: cleanText(c?.parentName || '', 200),
          advertiserId: cleanText(c?.advertiserId || '', 120), advertiserName: cleanText(c?.advertiserName || '', 100), status: cleanText(c?.status || '', 20),
          kpiMode: c?.kpiMode === 'db' ? 'db' : 'revenue',
          metrics: { spend: num(c?.metrics?.spend), clicks: num(c?.metrics?.clicks), impressions: num(c?.metrics?.impressions), dbCount: num(c?.metrics?.dbCount), purchases: num(c?.metrics?.purchases), revenue: num(c?.metrics?.revenue) },
        }))
        .filter(c => c.id && c.name && ['meta', 'naver', 'google'].includes(c.platform) && canToggleUnit(c.platform, c.targetType) && c.advertiserId);
      const resolved = new Map(); const targets = [];
      for (const c of raw) {
        const k = `${c.advertiserId}|${c.platform}`;
        if (!resolved.has(k)) resolved.set(k, await resolveCampaignAdvertiserId(requester, c.advertiserId, c.platform));
        const advertiserId = resolved.get(k);
        if (!advertiserId) continue;
        targets.push({ ...c, advertiserId, key: `${c.platform}~${c.targetType}~${c.id}`, platformLabel: PLATFORM_KO[c.platform] || c.platform });
      }
      if (!targets.length) return sendJson(res, 400, { error: raw.length ? CAMPAIGN_ACCESS_DENIED : '추천할 캠페인이 화면에 없습니다. 광고주·매체 필터를 확인해 주세요.' });
      const period = { from: /^\d{4}-\d{2}-\d{2}$/.test(body.from || '') ? body.from : '', to: /^\d{4}-\d{2}-\d{2}$/.test(body.to || '') ? body.to : '' };
      try {
        const result = await recommendCampaignOffs(targets, period);
        addLog({ action: 'ai_recommend_off', result: 'success', data: { candidates: targets.length, items: result.items.length } });
        return sendJson(res, 200, {
          summary: result.summary,
          items: result.items.map(i => ({ targetType: i.t.targetType, parentName: i.t.parentName, campaignId: i.t.id, campaignName: i.t.name, channel: i.t.platform, advertiserId: i.t.advertiserId, advertiserName: i.t.advertiserName, kpiMode: i.t.kpiMode, spend: i.t.metrics.spend, cpc: i.cpc, ctr: i.ctr, roas: i.roas, cpa: i.cpa, conv: i.conv, reason: i.reason, severity: i.severity })),
        });
      } catch (error) {
        return sendJson(res, error?.status || 502, { error: error?.message || 'AI 추천에 실패했습니다.' });
      }
    }

    // ── AI 채팅 예약: 말로 쓴 요청을 예약 후보로 해석만 합니다(저장·실행은 하지 않음) ──────
    // 확인 카드에서 "예약하기"를 누르면 화면이 /api/automation/rules로 예약을 저장하고,
    // 실제 ON/OFF는 기존 예약 스케줄러가 정한 시각에 실행합니다.
    if (req.method === 'POST' && pathname === '/api/campaigns/ai-schedule') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      if (denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
      const body = await readJson(req);
      const message = cleanText(body.message || '', 500);
      if (!message) return sendJson(res, 400, { error: '요청 문장을 입력하세요.' });
      const PLATFORM_KO = { meta: '메타', naver: '네이버', google: '구글', kakao: '카카오', karrot: '당근' };
      // 캠페인 관리 화면은 캠페인 목록을, 세트 화면은 그 캠페인 + 세트(광고세트·광고그룹) 목록을 보냅니다.
      const raw = (Array.isArray(body.campaigns) ? body.campaigns : []).slice(0, 600)
        .map(c => ({
          id: cleanText(c?.id || '', 120), name: cleanText(c?.name || '', 200), platform: cleanText(c?.platform || '', 20),
          targetType: ['adset', 'creative'].includes(c?.targetType) ? c.targetType : 'campaign', parentName: cleanText(c?.parentName || '', 200),
          advertiserId: cleanText(c?.advertiserId || '', 120), advertiserName: cleanText(c?.advertiserName || '', 100), status: cleanText(c?.status || '', 20),
          metrics: cleanScheduleMetrics(c?.metrics),
        }))
        .filter(c => c.id && c.name && ['meta', 'naver', 'google', 'kakao'].includes(c.platform) && c.advertiserId);
      // 접근 권한 확인은 캠페인·세트 화면과 같은 방식(같은 매체 계정이 연결된 광고주로 바꿔 처리)을 씁니다.
      const resolved = new Map();
      const campaigns = [];
      for (const c of raw) {
        const k = `${c.advertiserId}|${c.platform}`;
        if (!resolved.has(k)) resolved.set(k, await resolveCampaignAdvertiserId(requester, c.advertiserId, c.platform));
        const advertiserId = resolved.get(k);
        if (!advertiserId) continue;
        campaigns.push({ ...c, advertiserId, key: `${c.platform}~${c.targetType}~${c.id}`, platformLabel: PLATFORM_KO[c.platform] || c.platform });
      }
      if (!campaigns.length) return sendJson(res, 400, { error: raw.length ? CAMPAIGN_ACCESS_DENIED : '예약할 수 있는 캠페인이 화면에 없습니다. 광고주·매체 필터를 확인해 주세요.' });
      try {
        const day = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '';
        const scope = ['adset', 'creative'].includes(body.scope) ? body.scope : 'campaign';
        const result = await parseCampaignScheduleChat(message, campaigns, body.history, { scope, period: { from: day(body.from), to: day(body.to) } });
        addLog({ action: 'ai_schedule_parse', result: 'success', data: { message, actions: result.actions.length } });
        return sendJson(res, 200, {
          reply: result.reply, problems: result.problems, model: result.model,
          actions: result.actions.map(a => ({ targetType: a.targetType, parentName: a.parentName, campaignId: a.id, campaignName: a.name, channel: a.platform, advertiserId: a.advertiserId, advertiserName: a.advertiserName, action: a.action, cadence: a.cadence, date: a.date, weekdays: a.weekdays, time: a.time, reason: a.reason || '' })),
        });
      } catch (error) {
        return sendJson(res, error?.status || 502, { error: error?.message || 'AI 예약 해석에 실패했습니다.' });
      }
    }

    if (req.method === 'PUT' && pathname === '/api/campaigns') {
      // 캠페인 ON/OFF처럼 실제 계정에 변경을 가하는 쓰기 작업이라, 소재 재등록 센터와
      // 동일하게 campaign.edit 권한과 광고주 접근 범위를 반드시 검사합니다.
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const body = await readJson(req);
      const targetId = cleanText(body.id || '', 120);
      const targetType = ['adset', 'creative', 'keyword'].includes(body.targetType) ? body.targetType : 'campaign';
      const channel = cleanText(body.channel || '', 20);
      let advertiserId = cleanText(body.advertiserId || '', 120);
      const targetStatus = body.status === 'on' ? 'on' : body.status === 'off' ? 'off' : '';
      if (!targetId || !channel || !advertiserId || !targetStatus) return sendJson(res, 400, { error: 'id, channel, advertiserId, status(on|off)가 필요합니다.' });
      advertiserId = await resolveCampaignAdvertiserId(requester, advertiserId, channel);
      if (!advertiserId) return sendJson(res, 403, { error: CAMPAIGN_ACCESS_DENIED });
      if (denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
      try {
        const result = await toggleAdTargetStatus({ targetType, targetId, channel, advertiserId, targetStatus, logMeta: requesterLogMeta(requester) });
        if (targetType === 'creative') await saveCreativeStatus({ advertiserId, channel, id: targetId, name: cleanText(body.name || '', 200), status: targetStatus });
        return sendJson(res, 200, result);
      } catch (error) {
        return sendJson(res, error?.status || 502, { error: error?.message || '캠페인 상태 변경에 실패했습니다.' });
      }
    }



    // ── 네이버 파워링크 캠페인 만들기: 고를 값(사이트·캠페인·그룹) 불러오기 ─────────────
    if (req.method === 'GET' && pathname === '/api/campaigns/create/naver/options') {
      const q = new URL(req.url, 'http://x').searchParams;
      const access = await naverCreateAccess(req.requester, cleanText(q.get('advertiserId') || '', 120));
      if (access.error) return sendJson(res, access.status, { error: access.error });
      try {
        const data = await naverCreateLoad(access.credentials, { campaignId: cleanText(q.get('campaignId') || '', 120) });
        return sendJson(res, 200, { advertiserId: access.advertiserId, channels: data.channels, campaigns: data.campaigns, adgroups: data.adgroups });
      } catch (error) {
        return sendJson(res, 502, { error: `네이버에서 목록을 불러오지 못했어요: ${error?.message || error}` });
      }
    }

    // ── 미리보기: 검사만 하고 네이버에는 아무것도 만들지 않습니다 ─────────────
    if (req.method === 'POST' && (pathname === '/api/campaigns/create/naver/preview' || pathname === '/api/campaigns/create/naver')) {
      const body = await readJson(req);
      const access = await naverCreateAccess(req.requester, cleanText(body.advertiserId || '', 120));
      if (access.error) return sendJson(res, access.status, { error: access.error });
      const input = naverCreateInput(body);
      let context;
      try {
        context = await naverCreateLoad(access.credentials, { campaignId: input.mode === 'new-campaign' ? '' : input.campaignId, adgroupId: input.mode === 'add-to-adgroup' ? input.adgroupId : '' });
      } catch (error) {
        return sendJson(res, 502, { error: `네이버에서 계정 정보를 불러오지 못했어요: ${error?.message || error}` });
      }
      const { plan, errors, warnings } = normalizeNaverCreatePlan(input, context);
      if (pathname.endsWith('/preview')) {
        return sendJson(res, 200, { ok: !!plan, errors, warnings, summary: plan ? planSummary(plan) : null, planHash: plan ? planHash(plan) : null });
      }
      // ── 실제로 만들기: 미리보기에서 본 내용과 같을 때만 ──
      if (!plan) return sendJson(res, 400, { error: errors[0] || '입력 내용을 확인해 주세요.', errors });
      if (body.confirm !== true || String(body.planHash || '') !== planHash(plan)) {
        return sendJson(res, 409, { error: '미리보기 뒤에 내용이나 네이버 계정 상태가 바뀌었어요. 미리보기를 다시 확인해 주세요.' });
      }
      const lockKey = `${access.tenantId}:${access.advertiserId}`;
      if (naverCreateRunning.has(lockKey)) return sendJson(res, 409, { error: '이 광고주의 캠페인 만들기가 이미 진행 중이에요. 끝난 뒤에 다시 해 주세요.' });
      naverCreateRunning.add(lockKey);
      try {
        const outcome = await executeNaverCreatePlan(plan, {
          customerId: access.credentials.customerId,
          request: (method, uri, params, reqBody) => naverCreateRequest(method, uri, params, access.credentials, reqBody),
        });
        await addLog({
          action: NAVER_CREATE_ACTION, advertiserId: access.advertiserId, channel: 'naver',
          result: outcome.ok ? 'success' : (outcome.created.campaignId || outcome.created.adgroupId || outcome.created.keywordIds.length || outcome.created.adId ? 'partial' : 'fail'),
          requester: { id: req.requester.id, name: req.requester.name || '', email: req.requester.email || '' },
          data: {
            mode: plan.mode, campaignName: plan.campaign?.name || '', adgroupName: plan.adgroup?.name || '', keywordCount: plan.keywords.length,
            adType: plan.ad?.type || null, created: { ...outcome.created, keywordIds: undefined, keywordCount: outcome.created.keywordIds.length },
            failedKeywords: outcome.failedKeywords.slice(0, 50), steps: outcome.steps, stoppedAt: outcome.stoppedAt,
          },
        });
        return sendJson(res, 200, {
          ok: outcome.ok, stoppedAt: outcome.stoppedAt, steps: outcome.steps,
          created: { campaignId: outcome.created.campaignId, adgroupId: outcome.created.adgroupId, keywordCount: outcome.created.keywordIds.length, adId: outcome.created.adId },
          failedKeywords: outcome.failedKeywords,
        });
      } catch (error) {
        await addLog({ action: NAVER_CREATE_ACTION, advertiserId: access.advertiserId, channel: 'naver', result: 'fail', requester: { id: req.requester.id, name: req.requester.name || '' }, error: error?.message || String(error) });
        return sendJson(res, 502, { error: `만드는 중에 멈췄어요: ${error?.message || error}. 네이버 광고관리에서 만들어진 것이 있는지 확인해 주세요.` });
      } finally {
        naverCreateRunning.delete(lockKey);
      }
    }

    // ── 캠페인·광고그룹·세트 예산 즉시 수정 (Meta · 네이버) ─────────────────────
    if (req.method === 'PATCH' && pathname === '/api/campaigns/budget') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const body = await readJson(req);
      const targetId = cleanText(body.id || '', 120);
      const targetType = ['adset'].includes(body.targetType) ? body.targetType : 'campaign'; // adset = 네이버 광고그룹·Meta 광고세트
      const channel = cleanText(body.channel || '', 20);
      let advertiserId = cleanText(body.advertiserId || '', 120);
      const budget = Number(body.budget);
      const budgetType = body.budgetType === 'total' ? 'total' : 'daily';
      if (!targetId || !channel || !advertiserId || !budget) return sendJson(res, 400, { error: 'id, channel, advertiserId, budget이 필요합니다.' });
      if (!['meta', 'naver', 'google'].includes(channel)) return sendJson(res, 400, { error: `${channel} 매체는 예산 변경을 지원하지 않습니다.` });
      advertiserId = await resolveCampaignAdvertiserId(requester, advertiserId, channel);
      if (!advertiserId) return sendJson(res, 403, { error: CAMPAIGN_ACCESS_DENIED });
      if (denyUnlessPermitted(res, requester, 'campaign.edit')) return true;
      try {
        const result = await updateCampaignBudget({ campaignId: targetId, targetType, channel, advertiserId, budget, budgetType, logMeta: requesterLogMeta(requester) });
        await pgPool.query(
          `UPDATE campaigns SET budget=$1, budget_type=$2, updated_at=now() WHERE id=$3 AND tenant_id=$4`,
          [budget, budgetType, targetId, requester.tenantId]
        ).catch(() => {});
        return sendJson(res, 200, result);
      } catch (error) {
        return sendJson(res, error?.status || 502, { error: error?.message || '예산 변경에 실패했습니다.' });
      }
    }

    if (req.method === 'GET' && pathname === '/api/funnels/channels') {
      const tenantId = await getCurrentTenantId();
      const db = await pgReadDb(tenantId, { tables: ['daily'] });
      // 광고주 범위가 정해진 계정은 자기 광고주 성과만 합산합니다.
      const funnelScope = aiActionAdvertiserScope(req.requester);
      const byChannel = new Map();
      for (const m of db.dailyMetrics) {
        if (!inAdvertiserScope(funnelScope, m.advertiserId)) continue;
        const cur = byChannel.get(m.channel) || { spend: 0, impressions: 0, clicks: 0, leads: 0, purchases: 0, purchaseValue: 0 };
        cur.spend += m.spend || 0; cur.impressions += m.impressions || 0; cur.clicks += m.clicks || 0;
        cur.leads += m.dbCount || 0; cur.purchases += m.purchases || 0; cur.purchaseValue += m.revenue || 0;
        byChannel.set(m.channel, cur);
      }
      const rows = Array.from(byChannel.entries()).map(([platform, v]) => ({
        platform, status: 'connected',
        values: { spend: v.spend, impressions: v.impressions, clicks: v.clicks, leads: v.leads, purchases: v.purchases, purchaseValue: v.purchaseValue },
      }));
      return sendJson(res, 200, rows);
    }

    // ---- 광고 캘린더 (schedule-slots, PostgreSQL) --------------------------------------
    if (req.method === 'GET' && pathname === '/api/schedule-slots') {
      const tenantId = await getCurrentTenantId();
      const r = await pgPool.query(`SELECT id, data FROM schedule_slots WHERE tenant_id=$1`, [tenantId]);
      // 광고주 범위가 정해진 계정은 자기 광고주 일정만 봅니다.
      const slotScope = aiActionAdvertiserScope(req.requester);
      const rows = slotScope === null ? r.rows : r.rows.filter(row => inAdvertiserScope(slotScope, row.data?.advertiserId));
      return sendJson(res, 200, rows.map(row => ({ ...(row.data || {}), id: row.id })));
    }
    const slotMatch = pathname.match(/^\/api\/schedule-slots\/([^/]+)$/);
    if (slotMatch && req.method === 'PUT') {
      const id = decodeURIComponent(slotMatch[1]);
      const body = await readJson(req);
      const tenantId = await getCurrentTenantId();
      // 광고주 범위가 정해진 계정은 자기 광고주 일정만 만들고 고칠 수 있습니다.
      const slotScope = aiActionAdvertiserScope(req.requester);
      if (slotScope !== null) {
        if (!inAdvertiserScope(slotScope, body?.advertiserId)) return sendJson(res, 403, { error: '이 광고주의 일정을 저장할 권한이 없습니다.' });
        const cur = await pgPool.query(`SELECT tenant_id, data FROM schedule_slots WHERE id=$1`, [id]);
        if (cur.rows[0] && (String(cur.rows[0].tenant_id) !== String(tenantId) || !inAdvertiserScope(slotScope, cur.rows[0].data?.advertiserId))) return sendJson(res, 403, { error: '이 일정을 고칠 권한이 없습니다.' });
      }
      const saved = { ...body, id };
      await pgPool.query(
        `INSERT INTO schedule_slots (id, tenant_id, data) VALUES ($1,$2,$3)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [id, tenantId, JSON.stringify(saved)]
      );
      return sendJson(res, 200, saved);
    }
    if (slotMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(slotMatch[1]);
      const tenantId = await getCurrentTenantId();
      const slotScope = aiActionAdvertiserScope(req.requester);
      if (slotScope !== null) {
        const cur = await pgPool.query(`SELECT data FROM schedule_slots WHERE tenant_id=$1 AND id=$2`, [tenantId, id]);
        if (cur.rows[0] && !inAdvertiserScope(slotScope, cur.rows[0].data?.advertiserId)) return sendJson(res, 403, { error: '이 일정을 지울 권한이 없습니다.' });
      }
      await pgPool.query(`DELETE FROM schedule_slots WHERE tenant_id=$1 AND id=$2`, [tenantId, id]);
      return sendJson(res, 200, { ok: true });
    }

    // ---- 설정 > 매체 계정 연동: 구글 시트·GA4 연결 개수 요약 --------------------------------
    // 광고주별 화면(메타 잠재고객, 시트 데일리 보고)에서 만든 연결을 회사 전체 기준으로 셉니다.
    // 담당 광고주가 정해진 팀원은 그 광고주 것만 셉니다.
    if (req.method === 'GET' && pathname === '/api/integrations/overview') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      const scoped = !(requester.isOwner || !requester.advertiserIds);
      const scopeClause = scoped ? 'AND advertiser_id::text = ANY($2::text[])' : '';
      const params = scoped ? [tenantId, requester.advertiserIds] : [tenantId];
      const count = async (table, extra = '') => {
        try {
          const r = await pgPool.query(
            `SELECT COUNT(*)::int AS total, COUNT(DISTINCT advertiser_id)::int AS advertisers,
                    COUNT(*) FILTER (WHERE last_error IS NOT NULL AND last_error <> '')::int AS errors
             FROM ${table} WHERE tenant_id = $1 ${extra} ${scopeClause}`,
            params
          );
          return r.rows[0] || { total: 0, advertisers: 0, errors: 0 };
        } catch { return null; }
      };
      const [leadSheets, reportSheets, ga4] = pgPool
        ? await Promise.all([
            count('meta_lead_sheet_syncs', 'AND enabled = true'),
            count('report_sheet_links'),
            count('advertiser_ga4_links'),
          ])
        : [null, null, null];
      // 광고주별 시트·GA4 연결 상태(데이터 자동 수집 화면에서 선택한 광고주 기준으로 보여 줍니다).
      let advertisers = null;
      if (pgPool) {
        try {
          const r = await pgPool.query(
            `SELECT a.id AS advertiser_id, a.name AS advertiser_name,
                    l.c AS lead_count, l.last AS lead_last, l.e AS lead_errors,
                    rs.spreadsheet_title, rs.last_pushed_at, rs.last_error AS report_error, (rs.id IS NOT NULL) AS has_report,
                    g.property_id, g.last_synced_at AS ga4_last, g.last_error AS ga4_error
               FROM advertisers a
               LEFT JOIN report_sheet_links rs ON rs.advertiser_id = a.id
               LEFT JOIN advertiser_ga4_links g ON g.advertiser_id = a.id
               LEFT JOIN LATERAL (
                 SELECT COUNT(*)::int AS c, MAX(s.last_run_at) AS last,
                        COUNT(*) FILTER (WHERE s.last_error IS NOT NULL AND s.last_error <> '')::int AS e
                   FROM meta_lead_sheet_syncs s WHERE s.advertiser_id = a.id AND s.enabled = true
               ) l ON true
              WHERE a.tenant_id = $1 ${scoped ? 'AND a.id::text = ANY($2::text[])' : ''}
                AND (l.c > 0 OR rs.id IS NOT NULL OR g.id IS NOT NULL)
              ORDER BY a.name`,
            params
          );
          advertisers = r.rows.map(row => ({
            advertiserId: row.advertiser_id, advertiserName: row.advertiser_name,
            leadSheets: { count: row.lead_count || 0, lastRunAt: row.lead_last || null, errors: row.lead_errors || 0 },
            reportSheet: row.has_report ? { title: row.spreadsheet_title || '', lastPushedAt: row.last_pushed_at || null, error: row.report_error || null } : null,
            ga4: row.property_id ? { propertyId: row.property_id, lastSyncedAt: row.ga4_last || null, error: row.ga4_error || null } : null,
          }));
        } catch { advertisers = null; }
      }
      return sendJson(res, 200, { serviceAccount: Boolean(googleServiceAccount()), leadSheets, reportSheets, ga4, advertisers });
    }

    // ---- 데이터 수집 현황 -----------------------------------------------------------
    if (req.method === 'GET' && pathname === '/api/integrations/status') {
      const requester = req.requester;
      if (!requester) return sendJson(res, 401, { error: '인증이 필요합니다.' });
      const tenantId = await getCurrentTenantId();
      // 예전에는 pgReadDb(성과 4개 테이블 + 검증로그 + 활동로그 전체)를 통째로 읽었는데,
      // 이 화면에 필요한 건 광고주와 매체 계정뿐입니다. 관련 없는 테이블(예: sync_validation_logs)의
      // 스키마 문제 때문에 이 API 전체가 500으로 죽어 화면이 텅 비어 보이던 문제도 함께 없앱니다.
      const scopeClause = (requester.isOwner || !requester.advertiserIds) ? '' : 'AND a.id::text = ANY($2::text[])';
      const params = (requester.isOwner || !requester.advertiserIds) ? [tenantId] : [tenantId, requester.advertiserIds];
      const r = await pgPool.query(
        `SELECT a.id AS advertiser_id, a.name AS advertiser_name,
                m.channel, m.last_synced_at, m.last_row_count, m.last_sync_error
         FROM advertisers a JOIN media_accounts m ON m.advertiser_id = a.id
         WHERE a.tenant_id = $1 AND m.status = 'connected' ${scopeClause}
         ORDER BY a.name, m.channel`,
        params
      );
      const rows = r.rows.map(row => {
        const active = activeBackgroundSyncs.get(`${row.advertiser_id}|${row.channel}`);
        return {
          advertiserId: row.advertiser_id, advertiserName: row.advertiser_name, channel: row.channel,
          lastSyncedAt: row.last_synced_at || null,
          rowCount: row.last_row_count || 0,
          error: row.last_sync_error || null,
          syncing: Boolean(active),
          syncStartedAt: active?.startedAt || null,
          syncDays: active?.days || null,
          syncProgress: active?.progress || null,
        };
      });
      console.log(`[데이터 수집 현황] tenantId=${tenantId}, 연결된 매체 ${rows.length}행`);
      return sendJson(res, 200, { rows });
    }

    return sendJson(res, 404, { error: 'API 경로를 찾을 수 없습니다.' });
  } catch (error) {
    return sendJson(res, 500, { error: error instanceof Error ? error.message : '처리에 실패했습니다.' });
  }
}

// ============================================================
// 자동 동기화 스케줄러
// ------------------------------------------------------------
// 새 동기화 로직을 따로 만들지 않고, 이미 검증된 handleApi의 '/api/integrations/sync'
// 경로를 내부적으로 그대로 호출합니다(실제 HTTP 요청 없이, 가짜 req/res로 흉내).
// 이렇게 하면 수동 동기화와 자동 동기화가 항상 완전히 같은 코드로 동작합니다.
// ============================================================
const EventEmitter = (await import('node:events')).EventEmitter;

/** handleApi를 실제 HTTP 요청 없이 내부에서 호출합니다. */
async function callApiInternally(method, pathname, bodyObj) {
  const now = Math.floor(Date.now() / 1000);
  // 스케줄러용 내부 토큰은 사용자 로그인 세션과 무관하게 매번 새로 만듭니다(5분 유효).
  const internalToken = signToken({ sub: ADMIN_USER.id, email: ADMIN_USER.email, role: ADMIN_USER.role, iat: now, exp: now + INTERNAL_TOKEN_SECONDS });
  const req = new EventEmitter();
  req.method = method;
  req.url = pathname;
  req.headers = { authorization: `Bearer ${internalToken}`, 'content-type': 'application/json' };
  req.internalBody = bodyObj || {};
  process.nextTick(() => { req.emit('data', Buffer.from(JSON.stringify(bodyObj || {}))); req.emit('end'); });

  let statusCode = 0; let responseBody = null;
  const res = {
    writeHead(status) { statusCode = status; },
    end(body) { try { responseBody = body ? JSON.parse(body) : null; } catch { responseBody = body; } },
    getHeader() { return undefined; },
    setHeader() {},
  };
  await handleApi(req, res, pathname);
  return { status: statusCode, body: responseBody };
}

/** 지금 이 순간 연결되어 있는 모든 Meta/네이버 계정을 최근 N일 기준으로 자동 동기화합니다. */
/** 화면에서 "자동 동기화 상태"를 보여줄 수 있도록, 가장 최근 실행 결과를 메모리에 기록해둡니다. */
let autoSyncStatus = { lastRunAt: null, lastResult: null };

/** 프라미스가 정해진 시간 안에 끝나지 않으면 강제로 실패 처리합니다(매체 API가 응답 없이 멈추는 경우 대비). */
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} - ${ms / 1000}초 내에 응답이 없어 건너뜁니다.`)), ms)),
  ]);
}

let scheduledFullSyncRunning = false;
async function runScheduledSyncForAllAccounts(days = 3) {
  if (!pgPool) { console.log('[자동 동기화] DATABASE_URL이 없어 건너뜁니다.'); return; }
  if (scheduledFullSyncRunning) { console.log('[자동 동기화] 이전 자동 동기화가 아직 진행 중이라 이번 회차는 건너뜁니다.'); return; }
  scheduledFullSyncRunning = true;
  try { await runScheduledSyncForAllAccountsInner(days); } finally { scheduledFullSyncRunning = false; }
}
async function runScheduledSyncForAllAccountsInner(days) {
  const accounts = await pgPool.query(
    `SELECT m.tenant_id, m.advertiser_id, m.channel, a.name as advertiser_name
     FROM media_accounts m JOIN advertisers a ON a.id = m.advertiser_id
     WHERE m.status='connected' AND m.channel IN ('meta','naver','google','kakao','cafe24','naver_store')
     ORDER BY m.channel, a.name`
  );
  // 카카오모먼트는 하우투엠 카카오계정 로그인(비즈니스 토큰)이 있는 회사만 수집합니다. 로그인 전에는 실패로 세지 않고 건너뜁니다.
  const kakaoReadyTenants = new Set();
  if (kakaoMomentConfigured() && accounts.rows.some(r => r.channel === 'kakao')) {
    const r = await pgPool.query(`SELECT tenant_id FROM kakao_moment_auth`).catch(() => ({ rows: [] }));
    for (const row of r.rows) kakaoReadyTenants.add(String(row.tenant_id));
  }
  accounts.rows = accounts.rows.filter(r => r.channel !== 'kakao' || kakaoReadyTenants.has(String(r.tenant_id)));
  console.log(`[자동 동기화] 시작 - 연결된 계정 ${accounts.rows.length}개(meta ${accounts.rows.filter(r => r.channel === 'meta').length}, naver ${accounts.rows.filter(r => r.channel === 'naver').length}, google ${accounts.rows.filter(r => r.channel === 'google').length}), 최근 ${days}일 기준`);
  let success = 0, failed = 0;
  for (const row of accounts.rows) {
    const label = `${row.channel} · ${row.advertiser_name}`;
    try {
      // 계정 하나가 응답 없이 멈춰도(예: 매체 API 타임아웃) 여기서 일정 시간 뒤 강제로 다음 계정으로 넘어갑니다.
      // 이게 없으면 순서대로 도는 나머지 계정들이 전부 시도조차 되지 않고 멈춰버립니다.
      // 네이버 큰 계정(다방이사·바른제사)은 3일치에 4~5분이 걸려 예전 3분 제한에 걸렸고, 실제로는 계속 돌면서
      // 다음 네이버 계정과 겹쳐 429가 쏟아졌습니다. 네이버는 10분, 나머지는 3분까지 기다립니다.
      const result = await withTimeout(
        callApiInternally('POST', '/api/integrations/sync', { advertiserId: row.advertiser_id, channel: row.channel, days, skipFreshKeywords: true }),
        scheduledSyncTimeoutMs(row.channel),
        label
      );
      if (result.status === 200 && result.body?.ok) { success++; console.log(`[자동 동기화 성공] ${label}`); }
      else { failed++; console.error(`[자동 동기화 실패] ${label}:`, result.body?.error || `HTTP ${result.status}`); }
    } catch (error) {
      failed++;
      console.error(`[자동 동기화 예외] ${label}:`, error?.message || error);
    }
    // 매체 API에 요청이 한꺼번에 몰리지 않도록 계정 사이에 약간의 간격을 둡니다.
    await new Promise(r => setTimeout(r, 800));
  }
  console.log(`[자동 동기화] 완료 - 성공 ${success}개, 실패 ${failed}개 (총 ${accounts.rows.length}개 중)`);
  const result = { total: accounts.rows.length, success, failed };
  const runAt = new Date().toISOString();
  autoSyncStatus = { lastRunAt: runAt, lastResult: result };
  // 서버 재시작(배포 등)에도 이력이 남도록 DB에도 저장합니다. tenant가 여러 개일 수 있으니
  // 이번에 실제로 계정을 동기화한 tenant들에 대해서만 기록합니다.
  const tenantIds = [...new Set(accounts.rows.map(r => r.tenant_id))];
  if (tenantIds.length) {
    await pgPool.query(
      `UPDATE tenants SET auto_sync_last_run_at = $2, auto_sync_last_result = $3::jsonb WHERE id = ANY($1::uuid[])`,
      [tenantIds, runAt, JSON.stringify(result)]
    ).catch(err => console.error('[자동 동기화] 이력 DB 저장 실패:', err?.message || err));
  }
}

/**
 * 자동화 규칙 하나를 실제로 실행합니다. 실행 시작/종료를 항상 automation_runs에
 * 기록해서, "실행 기록" 화면이 실제 서버에서 벌어진 일을 보여주게 합니다.
 * trigger는 'scheduled'(서버 스케줄러가 예약 시각에 자동 실행) 또는 'manual'(사용자가
 * 화면에서 "지금 실행" 버튼을 눌러 즉시 실행)입니다.
 */
async function runAutomationRule(rule, trigger, meta = null, runBy = null) {
  const tenantId = rule.tenant_id;
  const runInsert = await pgPool.query(
    `INSERT INTO automation_runs (tenant_id, rule_id, rule_type, rule_name, advertiser_id, trigger, status) VALUES ($1,$2,$3,$4,$5,$6,'running') RETURNING id`,
    [tenantId, rule.id, rule.type, rule.name, rule.advertiser_id, trigger]
  );
  const runId = runInsert.rows[0].id;
  try {
    let result;
    if (rule.type === 'ad-copy') {
      result = await runAdCopyAutomationRule(rule);
    } else if (rule.type === 'notification') {
      result = await runNotificationAutomationRule(rule);
    } else if (rule.type === 'campaign') {
      result = await runCampaignAutomationRule(rule, trigger, runBy);
    } else if (rule.type === 'performance') {
      result = await runPerformanceAutomationRule(rule);
    } else if (rule.type === 'report') {
      // 보고서 자동 생성의 서버 사이드 계산 로직은 다음 단계에서 완성됩니다 - 지금은
      // 안전하게 "아직 지원 예정"으로 실패 처리하고, 화면에서 수동 생성은 그대로 가능합니다.
      throw Object.assign(new Error('보고서 자동 생성의 서버 실행은 아직 준비 중입니다. 화면에서 수동으로 생성해주세요.'), { status: 501 });
    } else if (rule.type === 'workflow') {
      throw Object.assign(new Error('작업 흐름의 서버 실행은 아직 준비 중입니다.'), { status: 501 });
    } else {
      throw new Error(`알 수 없는 자동화 유형: ${rule.type}`);
    }
    // meta: 예약 시각(scheduledFor)과 늦게 실행된 분(lateMinutes)을 실행 기록에 함께 남깁니다.
    const stored = meta ? { ...(result && typeof result === 'object' ? result : { value: result }), ...meta } : (result || {});
    await pgPool.query(`UPDATE automation_runs SET status='success', result=$2, finished_at=now() WHERE id=$1`, [runId, JSON.stringify(stored)]);
    await pgPool.query(`UPDATE automation_rules SET last_run_at=now() WHERE id=$1`, [rule.id]);
    // 1회성(once) 예약은 정해진 시각에 실제로 실행되고 나면 목적을 다한 것이므로, 자동으로
    // 중지 처리해서 "이미 실행 완료됨"이 명확히 보이게 합니다(수동 "지금 실행" 테스트는 제외).
    if (rule.type === 'campaign' && rule.config?.cadence === 'once' && trigger === 'scheduled') {
      await pgPool.query(`UPDATE automation_rules SET enabled=false WHERE id=$1`, [rule.id]);
    }
    return { runId, status: 'success', result };
  } catch (error) {
    await pgPool.query(`UPDATE automation_runs SET status='failed', error=$2, finished_at=now() WHERE id=$1`, [runId, error?.message || String(error)]);
    await pgPool.query(`UPDATE automation_rules SET last_run_at=now() WHERE id=$1`, [rule.id]);
    throw error;
  }
}

/** 광고 문구 자동 생성 - 이미 있는 AI 인프라(callExternalAdCopyAi)를 그대로 재사용합니다. */
async function runAdCopyAutomationRule(rule) {
  // 규칙에 광고주가 정해져 있고 그 광고주에 AI 키가 연결돼 있으면 광고주 키로 만듭니다.
  const key = rule.advertiser_id ? await loadAdvertiserAiKey(rule.tenant_id, rule.advertiser_id) : null;
  if (!key && !adCopyAiConfigured()) throw Object.assign(new Error('광고 문구 AI가 아직 연결되지 않았습니다.'), { status: 400 });
  const cfg = rule.config || {};
  const advRes = rule.advertiser_id ? await pgPool.query('SELECT name FROM advertisers WHERE id=$1', [rule.advertiser_id]) : { rows: [] };
  const brief = {
    advertiserName: advRes.rows[0]?.name || cfg.advertiserName || '', channel: cfg.channel || '', objective: cfg.objective || '',
    target: cfg.targetAudience || '', keyBenefit: cfg.keyBenefit || '', hookType: cfg.hookType || '',
  };
  const variants = await callExternalAdCopyAi(brief, { tenantId: rule.tenant_id, advertiserId: rule.advertiser_id || null, feature: 'ad-copy', key });
  // 생성된 결과는 규칙 담당자가 확인할 수 있도록 알림으로 남깁니다(광고 제작 화면에
  // 자동으로 새 프로젝트를 만들지는 않습니다 - 사람이 검토 후 반영하는 걸 기본으로 합니다).
  await pgPool.query(
    `INSERT INTO automation_notifications (tenant_id, rule_id, advertiser_id, title, message, recipient, channels)
     VALUES ($1,$2,$3,$4,$5,'content_manager','{internal}')`,
    [rule.tenant_id, rule.id, rule.advertiser_id, `[자동생성] ${rule.name} 광고 문구 ${variants.length}건`, `자동화 규칙 "${rule.name}"이 새 광고 문구 시안을 생성했습니다. 검토 후 광고 제작에 반영해주세요.`]
  );
  return { variantCount: variants.length };
}

/** 알림 자동화 - 조건 감시 로직의 1차 버전입니다. 예산 소진율(budget_pacing)만 우선
 * 지원하고, 나머지 트리거 타입은 다음 단계에서 이어서 구현합니다. */
async function runNotificationAutomationRule(rule) {
  const cfg = rule.config || {};
  if (cfg.triggerType !== 'budget_pacing' || !rule.advertiser_id) {
    return { skipped: true, reason: '이 트리거 타입은 서버 자동 감시가 아직 준비 중입니다.' };
  }
  const tenantId = rule.tenant_id;
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const spendRes = await pgPool.query(
    `SELECT COALESCE(SUM(spend),0) as total FROM (
       SELECT spend FROM campaign_daily_metrics WHERE advertiser_id=$1 AND date >= $2
     ) t`, [rule.advertiser_id, monthStart]
  ).catch(() => ({ rows: [{ total: 0 }] }));
  const spent = Number(spendRes.rows[0]?.total) || 0;
  const budgetRes = await pgPool.query('SELECT monthly_budget FROM advertisers WHERE id=$1', [rule.advertiser_id]);
  const budget = Number(budgetRes.rows[0]?.monthly_budget) || 0;
  const pacing = budget > 0 ? (spent / budget) * 100 : 0;
  const threshold = Number(cfg.threshold) || 90;
  if (pacing >= threshold) {
    await pgPool.query(
      `INSERT INTO automation_notifications (tenant_id, rule_id, advertiser_id, title, message, recipient, channels)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [tenantId, rule.id, rule.advertiser_id, `[예산 경고] ${rule.name}`, `이번 달 예산 소진율이 ${pacing.toFixed(1)}%에 도달했습니다(기준 ${threshold}%).`, cfg.recipient || 'admin', cfg.channels || ['internal']]
    );
    return { triggered: true, pacing };
  }
  return { triggered: false, pacing };
}

/** 캠페인 자동 ON/OFF + 예산 변경 - 검증된 API 함수들을 재사용합니다. */
async function runCampaignAutomationRule(rule, trigger = 'scheduled', runBy = null) {
  const cfg = rule.config || {};
  // 예약 실행은 "예약 · 만든 사람", 화면의 "지금 실행"은 누른 사람으로 기록합니다.
  const logMeta = trigger === 'manual' && runBy
    ? requesterLogMeta(runBy, { ruleId: rule.id, ruleName: rule.name, targetName: cfg.targetName || cfg.campaignName || '' })
    : { via: 'schedule', ruleId: rule.id, ruleName: rule.name, ownerId: cfg.createdBy?.userId || '', targetName: cfg.targetName || cfg.campaignName || '' };
  const targetType = ['adset', 'creative', 'keyword'].includes(cfg.targetType) ? cfg.targetType : 'campaign';
  const targetId = cfg.targetId || cfg.campaignId;
  if (!targetId || !cfg.channel || !rule.advertiser_id) {
    throw Object.assign(new Error('캠페인 자동화 설정이 올바르지 않습니다(targetId·channel·advertiserId 필요).'), { status: 400 });
  }
  if (cfg.action === 'budget_change') {
    const budget = Number(cfg.budget);
    if (!budget || budget <= 0) throw Object.assign(new Error('예산 금액이 올바르지 않습니다.'), { status: 400 });
    const result = await updateCampaignBudget({ campaignId: targetId, targetType: targetType === 'adset' ? 'adset' : 'campaign', channel: cfg.channel, advertiserId: rule.advertiser_id, budget, budgetType: cfg.budgetType || 'daily', logMeta });
    await pgPool.query(
      `INSERT INTO automation_notifications (tenant_id, rule_id, advertiser_id, title, message, recipient, channels) VALUES ($1,$2,$3,$4,$5,'admin','{internal}')`,
      [rule.tenant_id, rule.id, rule.advertiser_id, `[자동화] ${rule.name}`, `캠페인 "${cfg.targetName || targetId}"의 ${cfg.budgetType === 'total' ? '총' : '일'} 예산이 ₩${budget.toLocaleString()}으로 변경됐습니다.`]
    );
    return result;
  }
  if (!cfg.action) throw Object.assign(new Error('캠페인 자동화 설정이 올바르지 않습니다(action 필요).'), { status: 400 });
  const result = await toggleAdTargetStatus({ targetType, targetId, channel: cfg.channel, advertiserId: rule.advertiser_id, targetStatus: cfg.action, logMeta });
  if (targetType === 'creative') await saveCreativeStatus({ advertiserId: rule.advertiser_id, channel: cfg.channel, id: targetId, name: cfg.targetName || '', status: cfg.action });
  await pgPool.query(
    `INSERT INTO automation_notifications (tenant_id, rule_id, advertiser_id, title, message, recipient, channels)
     VALUES ($1,$2,$3,$4,$5,'admin','{internal}')`,
    [rule.tenant_id, rule.id, rule.advertiser_id, `[자동화] ${rule.name}`, `${{ campaign: '캠페인', adset: '광고 세트', creative: '소재', keyword: '키워드' }[targetType]} "${cfg.targetName || cfg.campaignName || targetId}"을(를) ${cfg.action === 'on' ? 'ON' : 'OFF'} 처리했습니다.`]
  );
  return result;
}

/**
 * AI 자동화 스케줄러 - 매분 깨어나서 "지금이 실행 시각인 규칙"이 있는지 확인합니다.
 * 광고 문구(cadence: weekly/monthly + time)와 알림(항상 매시 정각에 조건 재확인)을
 * 지원합니다. 같은 분에 중복 실행되지 않도록 규칙별 lastAutomationRunKey로 막습니다.
 */
const lastAutomationRunKeys = new Map();

/** 1회 예약이 너무 늦어 실행하지 않은 경우: 실패로 기록해 화면(실패·실행 기록)에 보이게 하고, 규칙을 끕니다. */
async function recordMissedCampaignRule(rule, at) {
  const cfg = rule.config || {};
  const what = cfg.action === 'on' ? '켜기' : cfg.action === 'off' ? '끄기' : '예약';
  const message = `예약 시각(${cfg.date} ${cfg.time}, 한국 시간)을 놓쳐 ${what}를 실행하지 않았습니다. 실행 기록이나 자동화 현황에서 "지금 ${cfg.action === 'on' ? '켜기' : '끄기'}"를 눌러 바로 실행할 수 있습니다.`;
  await pgPool.query(
    `INSERT INTO automation_runs (tenant_id, rule_id, rule_type, rule_name, advertiser_id, trigger, status, error, result, finished_at)
     VALUES ($1,$2,$3,$4,$5,'scheduled','failed',$6,$7,now())`,
    [rule.tenant_id, rule.id, rule.type, rule.name, rule.advertiser_id, message, JSON.stringify({ missed: true, scheduledFor: at.toISOString() })]
  );
  await pgPool.query(`UPDATE automation_rules SET enabled=false, last_run_at=now() WHERE id=$1 AND enabled=true`, [rule.id]);
  console.warn(`[AI 자동화] 놓친 1회 예약을 실패로 기록하고 껐습니다(${rule.id}, 예약 ${at.toISOString()}).`);
}

/** 캠페인 예약을 실행하지 못한 이유를 실행 기록에 남겨, 화면에서 보이게 합니다(조용히 건너뛰지 않음). */
async function recordSkippedCampaignRule(rule, message) {
  await pgPool.query(
    `INSERT INTO automation_runs (tenant_id, rule_id, rule_type, rule_name, advertiser_id, trigger, status, error, result, finished_at)
     VALUES ($1,$2,$3,$4,$5,'scheduled','failed',$6,$7,now())`,
    [rule.tenant_id, rule.id, rule.type, rule.name, rule.advertiser_id, message, JSON.stringify({ skipped: true })]
  );
  await pgPool.query(`UPDATE automation_rules SET last_run_at=now() WHERE id=$1`, [rule.id]);
}


/* ========================================================================
   광고 운영 > AI 추천·조치
   -----------------------------------------------------------------------
   계정 전체(캠페인·세트·소재)를 DB 성과로 훑어 끄는 걸 검토할 대상을 고르고(lib/aiActions.mjs),
   사람이 확인한 대상만 끄거나, 성과 규칙(type='performance')이 매일 정해진 시각에 알림/끄기를 합니다.
   광고주 계정은 구독 기능 권한 automationEnabled(유료)가 켜져 있어야 씁니다.
   ======================================================================== */
const AI_ACTION_RUN_TYPE = 'ai_action';
const AUTOMATION_PLAN_REQUIRED = '자동화 규칙을 사용하려면 유료 플랜 가입이 필요해요. 담당 매니저에게 문의해 주세요.';

/** 한국 시간 기준 어제 날짜 - 오늘은 아직 쌓이는 중이라 추천 계산에서 뺍니다. */
function kstYesterdayDate(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600000);
  return addDays(kst.toISOString().slice(0, 10), -1);
}

/** 요청자가 볼 수 있는 광고주 범위: null = 전체, 배열 = 그 광고주만 */

/** Meta·인스타그램 이미지 서버(https) 주소인지 확인합니다. 썸네일 프록시가 다른 곳으로 보내지 않게 합니다. */
const META_IMAGE_HOST_SUFFIXES = ['fbcdn.net', 'cdninstagram.com', 'fbsbx.com', 'facebook.com', 'instagram.com', 'akamaihd.net'];
function isMetaImageUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return META_IMAGE_HOST_SUFFIXES.some(suffix => host === suffix || host.endsWith(`.${suffix}`));
}

/** Meta 광고 번호(adId)로 지금 쓸 수 있는 썸네일 이미지 주소를 찾습니다. 못 찾으면 null. */
async function lookupMetaAdImageUrl(adId) {
  if (!adId || !metaConfigured()) return null;
  let imageUrl = null;
  try {
    const d = await metaGraphGet(`/${adId}`, {
      fields: 'creative{image_url,thumbnail_url.width(1080).height(1080),effective_instagram_media_id,effective_object_story_id,object_story_id,object_story_spec{link_data{picture},video_data{image_url}}}',
    });
    const c = d?.creative;
    // 1순위: 인스타그램 미디어 ID → IG API media_url
    if (c?.effective_instagram_media_id) {
      try {
        const ig = await metaGraphGet(`/${c.effective_instagram_media_id}`, { fields: 'media_url,thumbnail_url' });
        imageUrl = ig?.media_url || ig?.thumbnail_url || null;
      } catch (igErr) {
        console.warn('[creative-thumb] IG media 조회 실패:', igErr?.message);
      }
    }
    // 2순위: Facebook 페이지 게시물 → full_picture
    if (!imageUrl) {
      const postId = c?.effective_object_story_id || c?.object_story_id;
      if (postId) {
        try {
          const post = await metaGraphGet(`/${postId}`, { fields: 'full_picture' });
          imageUrl = post?.full_picture || null;
        } catch (postErr) {
          console.warn('[creative-thumb] 페이스북 게시물 조회 실패:', postErr?.message);
        }
      }
    }
    // 3순위: creative 직접 필드
    if (!imageUrl) {
      imageUrl = c?.image_url || c?.object_story_spec?.link_data?.picture || c?.object_story_spec?.video_data?.image_url || c?.thumbnail_url || null;
    }
  } catch (e) {
    console.warn('[creative-thumb] Meta API 조회 실패:', e?.message);
  }
  return imageUrl;
}

/** 요청자의 광고주 범위 안에 있는 광고주 ID인지(범위 null = 전체). */
function inAdvertiserScope(scope, advertiserId) {
  if (scope === null) return true;
  return advertiserId != null && advertiserId !== '' && scope.includes(String(advertiserId));
}

/**
 * Meta 대상(캠페인·광고 등) ID가 요청자가 볼 수 있는 광고주 소속인지 확인합니다.
 * 전체 광고주를 보는 계정은 그대로 통과하고, 광고주 범위가 정해진 계정(광고주 계정, 담당 광고주가
 * 정해진 팀원)은 담당 광고주 중 한 곳의 소속으로 확인될 때만 통과합니다.
 */
async function metaTargetInRequesterScope(requester, tenantId, targetId) {
  const scope = aiActionAdvertiserScope(requester);
  if (scope === null) return true;
  for (const advertiserId of scope.slice(0, 10)) {
    const r = await checkMetaTargetOwnership(tenantId, advertiserId, targetId);
    if (r.owned) return true;
  }
  return false;
}

const ADVERTISER_ACCOUNT_SCOPE_ERROR = '광고주 계정은 광고주 1곳만 볼 수 있어요. 전체 광고주나 여러 광고주로 바꿀 수 없습니다.';

function aiActionAdvertiserScope(requester) {
  return advertiserScopeOf(requester);
}

/**
 * 이 계정이 유료 플랜(자동화) 확인 대상인지와, 지금 자동화를 쓸 수 있는지.
 * 좌측 메뉴의 유료 메뉴 잠금(GET /api/me/automation-plan)과 API 402 차단이 같은 기준을 씁니다.
 * @returns {Promise<{ gated: boolean, allowed: boolean }>}
 */
async function automationPlanStatus(requester) {
  // 광고주 포털 계정과, 광고주 한 곳만 보는 팀원 계정은 그 광고주의 구독에 자동화가 켜져 있어야 합니다.
  const { gated, advertiserId } = automationPlanScope(requester);
  if (!gated) return { gated: false, allowed: true };
  let allowed = false;
  if (advertiserId && pgPool) {
    try {
      const sub = await pgPool.query('SELECT entitlements, status FROM advertiser_subscriptions WHERE advertiser_id = $1', [advertiserId]);
      const row = sub.rows[0];
      allowed = Boolean(row && row.status !== 'cancelled' && row.status !== 'paused' && automationAllowedFor(row.entitlements));
    } catch (error) {
      console.error('[AI 추천·조치] 구독 확인 실패:', error?.message || error);
    }
  }
  return { gated: true, allowed };
}

/** 광고주 계정이면 구독 기능 권한(automationEnabled)을 확인합니다. 막혔으면 true(응답 보냄). */
async function denyUnlessAutomationPlan(res, requester) {
  const { allowed } = await automationPlanStatus(requester);
  if (allowed) return false;
  sendJson(res, 402, { error: AUTOMATION_PLAN_REQUIRED, code: 'automation_plan_required' });
  return true;
}

/** 규칙을 만든 사람이 광고주 계정이면 실행 직전에 구독을 다시 확인합니다(해지 뒤 자동 실행 방지). */
async function automationPlanStillActive(rule) {
  const creator = rule.config?.createdBy;
  if (!creator?.advertiserAccount) return true;
  if (!rule.advertiser_id) return false;
  const sub = await pgPool.query('SELECT entitlements, status FROM advertiser_subscriptions WHERE advertiser_id = $1', [rule.advertiser_id]);
  const row = sub.rows[0];
  return Boolean(row && row.status !== 'cancelled' && row.status !== 'paused' && automationAllowedFor(row.entitlements));
}

async function loadAiActionRecommendations({ tenantId, advertiserIds, thresholds, endDate }) {
  const t = normalizeThresholds(thresholds);
  const end = endDate || kstYesterdayDate();
  const win = windowsFor(end, t.days);
  const scope = advertiserIds === null || advertiserIds === undefined ? null : advertiserIds.map(String);
  if (scope && !scope.length) return { items: [], period: { from: win.curFrom, to: win.curTo, compareFrom: win.prevFrom, compareTo: win.prevTo }, thresholds: t };
  const [creative, campaign, status, names] = await Promise.all([
    pgQueryWithRetry(AI_ACTIONS_CREATIVE_SQL, [tenantId, win.prevFrom, win.curTo, scope]),
    pgQueryWithRetry(AI_ACTIONS_CAMPAIGN_SQL, [tenantId, win.prevFrom, win.curTo, scope]),
    pgQueryWithRetry(AI_ACTIONS_STATUS_SQL, [tenantId, scope]),
    pgQueryWithRetry(`SELECT id::text AS id, name FROM advertisers WHERE tenant_id=$1`, [tenantId]),
  ]);
  const advertiserNames = Object.fromEntries(names.rows.map(r => [r.id, r.name]));
  return buildOffRecommendations({ creativeRows: creative.rows, campaignRows: campaign.rows, statusRows: status.rows, endDate: end, thresholds: t, advertiserNames });
}

const AI_UNIT_TARGET = { campaign: 'campaign', adset: 'adset', creative: 'creative' };
const AI_UNIT_LABEL = { campaign: '캠페인', adset: '세트', creative: '소재' };

/**
 * 대상 하나를 매체에서 끄고 상태 표(ad_entity_status)에 남깁니다.
 * 직접 끄기는 recordAiActionRun으로 하나씩, 성과 규칙은 규칙 실행 기록 하나에 모아 남깁니다.
 */
async function turnOffAiActionTarget({ tenantId, item, trigger, actor, logMeta = null }) {
  const targetType = AI_UNIT_TARGET[item.unit];
  if (!targetType) throw Object.assign(new Error('알 수 없는 단위입니다.'), { status: 400 });
  await toggleAdTargetStatus({ targetType, targetId: item.id, channel: item.channel, advertiserId: item.advertiserId, targetStatus: 'off', logMeta: { targetName: item.name, ...(logMeta || {}) } });
  await upsertEntityStatuses(tenantId, item.advertiserId, item.channel, { [targetType]: [{ id: item.id, name: item.name, status: 'off' }] })
    .catch(error => console.error('[AI 추천·조치] 상태 저장 실패:', error?.message || error));
  return { ok: true, trigger, actor };
}

async function recordAiActionRun({ tenantId, item, status, error, actor }) {
  await pgPool.query(
    `INSERT INTO automation_runs (tenant_id, rule_id, rule_type, rule_name, advertiser_id, trigger, status, error, result, finished_at)
     VALUES ($1,NULL,$2,$3,$4,'manual',$5,$6,$7,now())`,
    [tenantId, AI_ACTION_RUN_TYPE, `${AI_UNIT_LABEL[item.unit] || ''} 끄기 · ${String(item.name || item.id).slice(0, 150)}`, item.advertiserId, status, error || null,
      JSON.stringify({ action: 'off', unit: item.unit, id: item.id, channel: item.channel, name: item.name, campaignName: item.campaignName || '', signals: (item.signals || []).map(s => s.label || SIGNAL_LABEL[s.code] || s.code), spend: item.metrics?.spend ?? null, by: actor || null })]
  ).catch(e => console.error('[AI 추천·조치] 실행 기록 실패:', e?.message || e));
}

/** 성과 규칙 실행: 조건에 맞는 대상을 알림으로 보내거나, 최대 N개까지 끕니다. */
async function runPerformanceAutomationRule(rule) {
  if (!(await automationPlanStillActive(rule))) {
    throw Object.assign(new Error('이 광고주의 구독에 자동화가 꺼져 있어 실행하지 않았습니다.'), { status: 402 });
  }
  const cfg = normalizePerformanceConfig(rule.config || {});
  const scope = rule.advertiser_id ? [String(rule.advertiser_id)] : null;
  const rec = await loadAiActionRecommendations({ tenantId: rule.tenant_id, advertiserIds: scope, thresholds: cfg.thresholds });
  const matched = matchPerformanceRule(rec.items, cfg);
  const summary = matched.slice(0, 20).map(i => ({ unit: i.unit, id: i.id, channel: i.channel, name: i.name, advertiserId: i.advertiserId, advertiserName: i.advertiserName, signals: i.signals.map(s => s.label), spend: Math.round(i.metrics.spend) }));
  if (!matched.length) return { matched: 0, period: rec.period, action: cfg.action };
  if (cfg.action === 'notify') {
    const lines = summary.slice(0, 10).map(i => `· ${AI_UNIT_LABEL[i.unit]} ${i.name} (${i.signals.join(', ')})`).join('\n');
    await pgPool.query(
      `INSERT INTO automation_notifications (tenant_id, rule_id, advertiser_id, title, message, recipient, channels) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [rule.tenant_id, rule.id, rule.advertiser_id, `[OFF 추천] ${rule.name} - ${matched.length}건`, `${rec.period.from}~${rec.period.to} 성과 기준으로 끄는 걸 검토할 대상입니다.\n${lines}`, 'admin', ['internal']]
    );
    return { matched: matched.length, action: 'notify', period: rec.period, items: summary };
  }
  const offs = []; const failures = [];
  for (const item of matched.filter(i => i.canToggle).slice(0, cfg.maxOffPerRun)) {
    try {
      await turnOffAiActionTarget({ tenantId: rule.tenant_id, item, trigger: 'scheduled', actor: `규칙 ${rule.name}`, logMeta: { via: 'performance', ruleId: rule.id, ruleName: rule.name, ownerId: (rule.config || {}).createdBy?.userId || '' } });
      offs.push({ unit: item.unit, id: item.id, channel: item.channel, name: item.name, signals: item.signals.map(s => s.label), spend: Math.round(item.metrics.spend) });
    } catch (error) {
      failures.push({ unit: item.unit, id: item.id, name: item.name, error: error?.message || String(error) });
    }
  }
  if (offs.length || failures.length) {
    await pgPool.query(
      `INSERT INTO automation_notifications (tenant_id, rule_id, advertiser_id, title, message, recipient, channels) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [rule.tenant_id, rule.id, rule.advertiser_id, `[자동 OFF] ${rule.name} - ${offs.length}건 끔${failures.length ? `, ${failures.length}건 실패` : ''}`,
        [...offs.map(i => `· 끔: ${AI_UNIT_LABEL[i.unit]} ${i.name} (${i.signals.join(', ')})`), ...failures.map(f => `· 실패: ${AI_UNIT_LABEL[f.unit]} ${f.name} - ${f.error}`)].join('\n'), 'admin', ['internal']]
    ).catch(e => console.error('[AI 추천·조치] 알림 기록 실패:', e?.message || e));
  }
  if (failures.length && !offs.length) {
    throw Object.assign(new Error(`끄기에 모두 실패했습니다: ${failures.map(f => `${f.name} - ${f.error}`).join(' / ').slice(0, 900)}`), { status: 502 });
  }
  return { matched: matched.length, action: 'off', period: rec.period, turnedOff: offs, failures };
}

function scheduleAutomationRules() {
  setInterval(async () => {
    if (!pgPool) return;
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: 'numeric', hour12: false, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      const get = (type) => parts.find(p => p.type === type)?.value;
      const hour = Number(get('hour')); const minute = Number(get('minute'));
      const dayOfMonth = Number(get('day')); const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      const weekday = weekdayMap[get('weekday')];
      const dateKey = `${get('year')}-${get('month')}-${get('day')}-${hour}-${minute}`;
      const timeNow = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      const nowDate = new Date();

      // 정기 실행: enabled=true인 규칙만 조회하되, 해당 테넌트가 활성 상태인지도 확인합니다.
      // 직원 권한 회수·계정 정지 후에도 정기 실행이 계속되지 않도록, 규칙별 소유 광고주의
      // 상태를 실행 직전에 재확인합니다(광고주 계정이 정지됐으면 건너뜁니다).
      const rules = await pgPool.query(`SELECT * FROM automation_rules WHERE enabled = true AND type IN ('ad-copy','notification','campaign','performance')`);
      for (const rule of rules.rows) {
        if (lastAutomationRunKeys.get(rule.id) === dateKey) continue; // 이 분에 이미 처리함
        const cfg = rule.config || {};
        let due = false;
        let campaignMeta = null;
        if (rule.type === 'ad-copy') {
          if (cfg.cadence === 'monthly' && cfg.dayOfMonth === dayOfMonth && cfg.time === timeNow) due = true;
          if (cfg.cadence === 'weekly' && cfg.weekday === weekday && cfg.time === timeNow) due = true;
        } else if (rule.type === 'notification') {
          // 알림 조건은 예약 시각이 아니라 "주기적으로 계속 감시"하는 성격이라, 정각(0분)마다 재확인합니다.
          if (minute === 0) due = true;
        } else if (rule.type === 'performance') {
          // 성과 규칙(AI 추천·조치): 매일 정한 시각 이후 그날 아직 안 돌았으면 실행합니다(늦게라도 그날 안에 한 번).
          const decision = performanceRuleDue(rule, nowDate);
          if (!decision.due) continue;
          const occurrenceKey = `performance@${decision.at.toISOString()}`;
          if (lastAutomationRunKeys.get(rule.id) === occurrenceKey) continue;
          lastAutomationRunKeys.set(rule.id, occurrenceKey);
          due = true;
        } else if (rule.type === 'campaign') {
          // 캠페인/소재 ON/OFF는 once/daily/weekly/monthly 중 하나입니다. 정확히 그 1분에만 실행하면
          // 서버 재시작·DB 대기 등으로 그 1분을 놓쳤을 때 영영 실행되지 않으므로(2026-12-11 실제 발생),
          // "가장 최근 예약 시각 이후 아직 실행 안 됨"이면 늦게라도 실행합니다(3시간까지).
          const decision = campaignRuleDecision(rule, nowDate);
          if (decision.action === 'skip') continue;
          const occurrenceKey = `campaign@${decision.at.toISOString()}`;
          if (lastAutomationRunKeys.get(rule.id) === occurrenceKey) continue; // 이 예약 시각은 이미 처리 중/처리함
          lastAutomationRunKeys.set(rule.id, occurrenceKey);
          if (decision.action === 'missed') {
            await recordMissedCampaignRule(rule, decision.at).catch(error => {
              lastAutomationRunKeys.delete(rule.id); // 기록에 실패하면 다음 확인 때 다시 시도합니다.
              console.error(`[AI 자동화] 놓친 예약 기록 실패(${rule.id}):`, error?.message || error);
            });
            continue;
          }
          campaignMeta = { scheduledFor: decision.at.toISOString(), lateMinutes: decision.lateMinutes };
          if (decision.lateMinutes > 0) console.log(`[AI 자동화] 예약 시각을 ${decision.lateMinutes}분 놓친 규칙을 지금 실행합니다(${rule.id}).`);
          due = true;
        }
        if (!due) continue;
        if (rule.type !== 'campaign' && rule.type !== 'performance') lastAutomationRunKeys.set(rule.id, dateKey);
        // 광고주가 삭제됐으면 정기 실행을 건너뜁니다(삭제 후 잔존 실행 방지).
        // advertisers 테이블엔 status 칸이 없습니다. 예전엔 없는 칸을 조회해 쿼리가 늘 실패했고,
        // 그 실패를 "광고주 없음"으로 처리해 광고주가 연결된 예약이 전부 조용히 건너뛰어졌습니다(2026-12-11 확인).
        // 이제 존재 여부만 보고, 조회 자체가 실패하면 건너뛰지 않고 다음 확인 때 다시 시도합니다.
        if (rule.advertiser_id) {
          let advCheck;
          try {
            advCheck = await pgPool.query(`SELECT id FROM advertisers WHERE id=$1 AND tenant_id=$2`, [rule.advertiser_id, rule.tenant_id]);
          } catch (error) {
            if (rule.type === 'campaign' || rule.type === 'performance') lastAutomationRunKeys.delete(rule.id);
            console.error(`[AI 자동화] 광고주 확인 실패 - 다음 확인 때 다시 시도(${rule.id}):`, error?.message || error);
            continue;
          }
          if (!advCheck.rows.length) {
            console.warn(`[AI 자동화] 광고주를 찾을 수 없어 규칙 건너뜀(${rule.id}, advertiser_id=${rule.advertiser_id})`);
            if (rule.type === 'campaign') {
              await recordSkippedCampaignRule(rule, '연결된 광고주를 찾을 수 없어 예약을 실행하지 않았습니다. 광고주가 삭제됐는지 확인해 주세요.')
                .catch(error => console.error(`[AI 자동화] 건너뜀 기록 실패(${rule.id}):`, error?.message || error));
            }
            continue;
          }
        }
        runAutomationRule(rule, 'scheduled', campaignMeta).catch(error => {
          // 캠페인 예약은 실행 기록조차 못 남긴 실패(예: DB 연결 대기 시간 초과)면 다음 확인 때 다시 시도합니다.
          // 매체 API 실패처럼 실행 기록이 남은 경우엔 last_run_at이 갱신돼 다시 실행하지 않습니다.
          if (rule.type === 'campaign' || rule.type === 'performance') lastAutomationRunKeys.delete(rule.id);
          console.error(`[AI 자동화] 규칙 실행 실패(${rule.id}):`, error?.message || error);
        });
      }
    } catch (error) {
      console.error('[AI 자동화] 스케줄러 오류:', error?.message || error);
    }
  }, 60_000);
  console.log('[AI 자동화] 스케줄러 시작 - 매분 예약 시각을 확인합니다.');
}

/* ========================================================================
   부정클릭차단 (lib/clickGuard.mjs)
   -----------------------------------------------------------------------
   추적 스크립트가 광고 클릭만 1건씩 기록하고(click_guard_clicks), 5분마다 광고주별로 묶어
   의심 IP를 판정해 네이버 검색광고 IP 노출 제외(/tool/ip-exclusions)와 구글 광고 캠페인 제외
   기준(ipBlock)에 등록합니다. 차단은 block_days 뒤 자동 해제, 클릭 기록은 retention_days 뒤 삭제.
   ======================================================================== */
let assetLibraryReady = null;
/** 자산 보관함·공유 자료 테이블 */
async function ensureAssetLibraryTables() {
  if (!pgPool) return;
  if (!assetLibraryReady) assetLibraryReady = pgPool.query(ASSET_LIBRARY_SCHEMA_SQL).catch(error => { assetLibraryReady = null; throw error; });
  await assetLibraryReady;
}
/** 파일 원본을 그대로 읽기(최대 maxBytes). 넘으면 413용 오류. */
function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', chunk => {
      if (tooBig) return;
      size += chunk.length;
      if (size > maxBytes) { tooBig = true; const e = new Error('too-big'); e.code = 'TOO_BIG'; reject(e); req.resume(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!tooBig) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}
let advertiserApprovalsReady = null;
/** 광고주 > 승인 요청 테이블. schema.sql 적용이 잠금 경합으로 건너뛰어져도 있게 합니다. */
async function ensureAdvertiserApprovalsTable() {
  if (!pgPool) return;
  if (!advertiserApprovalsReady) advertiserApprovalsReady = pgPool.query(ADVERTISER_APPROVALS_TABLE_SQL).catch(error => { advertiserApprovalsReady = null; throw error; });
  await advertiserApprovalsReady;
}

let reportCheckTablesReady = null;
/** 업무 > 보고 체크 테이블. 서버 시작 때 schema.sql 적용이 건너뛰어졌어도 처음 쓸 때 만들어 둡니다. */
async function ensureReportCheckTables() {
  if (!pgPool) return;
  if (!reportCheckTablesReady) reportCheckTablesReady = pgPool.query(REPORT_CHECK_SCHEMA_SQL).catch(error => { reportCheckTablesReady = null; throw error; });
  await reportCheckTablesReady;
}

let dailyReportTablesReady = null;
/** 보고서 > 데일리 보고 테이블(보고 체크 테이블도 함께 씁니다). */
async function ensureDailyReportTables() {
  await ensureReportCheckTables();
  if (!pgPool) return;
  if (!dailyReportTablesReady) dailyReportTablesReady = pgPool.query(DAILY_REPORT_SCHEMA_SQL).catch(error => { dailyReportTablesReady = null; throw error; });
  await dailyReportTablesReady;
}

let clickGuardTablesReady = false;
/** 서버 시작 때 schema.sql 적용이 잠금 경합으로 건너뛰어졌어도 부정클릭차단 테이블은 있게 합니다. */
async function ensureClickGuardTables() {
  if (clickGuardTablesReady || !pgPool) return;
  const schemaSql = fs.readFileSync(path.join(baseDir, 'db', 'schema.sql'), 'utf8');
  const start = schemaSql.indexOf('CREATE TABLE IF NOT EXISTS click_guard_sites');
  const end = schemaSql.indexOf('-- 구독 상품 \'부정클릭차단\'');
  if (start >= 0 && end > start) await pgPool.query(schemaSql.slice(start, end));
  clickGuardTablesReady = true;
}

/** 사이트 키 → 사이트 행 캐시(수집 요청마다 DB를 읽지 않으려고 5분 보관) */
const clickGuardSiteCache = new Map();
async function clickGuardSiteByKey(siteKey) {
  const hit = clickGuardSiteCache.get(siteKey);
  if (hit && hit.expiresAt > Date.now()) return hit.site;
  await ensureClickGuardTables();
  const r = await pgPool.query('SELECT id, tenant_id, advertiser_id, enabled FROM click_guard_sites WHERE site_key = $1', [siteKey]);
  const site = r.rows[0] || null;
  if (clickGuardSiteCache.size > 5000) clickGuardSiteCache.clear();
  clickGuardSiteCache.set(siteKey, { site, expiresAt: Date.now() + 5 * 60_000 });
  return site;
}

/** 수집 요청 제한: IP당 1분에 20건(스크립트 남용·DB 쓰기 폭주 방지) */
const clickGuardCollectHits = new Map();
function clickGuardCollectAllowed(ip) {
  const now = Date.now();
  const e = clickGuardCollectHits.get(ip);
  if (!e || e.resetAt < now) { clickGuardCollectHits.set(ip, { count: 1, resetAt: now + 60_000 }); return true; }
  if (e.count >= 20) return false;
  e.count++;
  return true;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of clickGuardCollectHits) if (v.resetAt < now) clickGuardCollectHits.delete(k); }, 10 * 60_000).unref?.();

function readSmallBody(req, limit = 4096) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > limit) { req.destroy(); resolve(null); } });
    req.on('end', () => resolve(raw));
    req.on('error', () => resolve(null));
  });
}

/** 로그인 없이 열리는 주소: 추적 스크립트(GET /api/cg/t.js)와 클릭 수집(POST /api/cg/c). 처리했으면 true. */
async function handleClickGuardPublic(req, res, pathname) {
  if (pathname === '/api/cg/t.js' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(CLICK_GUARD_TRACKER_JS);
    return true;
  }
  if (pathname === '/api/cg/c') {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return true; }
    if (req.method !== 'POST') { res.writeHead(405, cors); res.end(); return true; }
    // 결과와 상관없이 항상 204로 답합니다(어떤 키가 유효한지 밖에서 알 수 없게).
    const done = () => { if (!res.headersSent) { res.writeHead(204, cors); res.end(); } return true; };
    try {
      if (!pgPool) return done();
      const ip = clientIpFromRequest(req);
      if (!ip || isPrivateOrLocalIp(ip) || !clickGuardCollectAllowed(ip)) return done();
      const ua = String(req.headers['user-agent'] || '');
      if (isBotUserAgent(ua)) return done();
      const raw = await readSmallBody(req);
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
      const payload = parseCollectPayload(body, ua);
      if (!payload) return done();
      const site = await clickGuardSiteByKey(payload.siteKey);
      if (!site || !site.enabled) return done();
      await pgPool.query(
        `INSERT INTO click_guard_clicks (tenant_id, advertiser_id, ip, device_id, media, keyword, is_mobile, user_agent, page_url)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [site.tenant_id, site.advertiser_id, ip, payload.deviceId, payload.media, payload.keyword, payload.isMobile, payload.userAgent, payload.pageUrl]
      );
    } catch (error) {
      console.error('[부정클릭차단] 클릭 수집 실패:', error?.message || error);
    }
    return done();
  }
  return false;
}

async function clickGuardNaverCredentials(tenantId, advertiserId) {
  const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver').catch(() => null);
  if (!account || account.status !== 'connected' || !account.api_key || !account.secret_key || !account.account_id) return null;
  return { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
}
async function clickGuardGoogleCustomerId(tenantId, advertiserId) {
  if (!googleAdsConfigured()) return null;
  const account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'google').catch(() => null);
  if (!account || account.status !== 'connected' || !account.account_id) return null;
  try { return normalizeGoogleCustomerId(account.account_id); } catch { return null; }
}

/** 네이버: IP 노출 제외 등록. 이미 등록된 IP면 그 ID를 씁니다. */
async function clickGuardNaverBlock(credentials, ips, existingMap) {
  const out = new Map();
  for (const ip of ips) {
    if (existingMap.has(ip)) { out.set(ip, { status: 'blocked', filterId: existingMap.get(ip) }); continue; }
    try {
      const row = await naverApiRequest('POST', '/tool/ip-exclusions', {}, credentials, { filterIp: ip, memo: 'HOWTOM 부정클릭차단' });
      out.set(ip, { status: 'blocked', filterId: row?.ipFilterId != null ? String(row.ipFilterId) : null });
    } catch (error) {
      out.set(ip, { status: 'failed', error: `네이버: ${String(error?.message || error).slice(0, 200)}` });
    }
  }
  return out;
}

/** 구글: 켜져 있는 캠페인마다 IP 제외 기준을 넣습니다(구글은 계정 단위 IP 제외를 API로 지원하지 않음). */
async function clickGuardGoogleBlock(customerId, ips) {
  const out = new Map(ips.map(ip => [ip, { ok: 0, fail: 0, criteria: [], error: null }]));
  const campaigns = (await googleAdsListCampaigns(customerId, { activeOnly: true })).filter(c => GOOGLE_IP_BLOCK_CHANNELS.has(c.channelType));
  if (!campaigns.length) return { results: out, campaigns: 0 };
  const ops = [];
  for (const ip of ips) for (const c of campaigns) ops.push({ ip, create: { campaign: `customers/${customerId}/campaigns/${c.id}`, negative: true, ipBlock: { ipAddress: ip } } });
  for (let i = 0; i < ops.length; i += 1000) {
    const part = ops.slice(i, i + 1000);
    try {
      const resp = await fetch(`${GOOGLE_ADS_BASE}/customers/${customerId}/campaignCriteria:mutate`, {
        method: 'POST', headers: await googleAdsHeaders(),
        body: JSON.stringify({ operations: part.map(o => ({ create: o.create })), partialFailure: true }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(googleAdsErrorMessage(data, resp.status));
      const results = Array.isArray(data?.results) ? data.results : [];
      part.forEach((o, idx) => {
        const r = out.get(o.ip);
        const name = results[idx]?.resourceName;
        if (name) { r.ok++; r.criteria.push(name); } else { r.fail++; r.error = r.error || '일부 캠페인에 등록하지 못했어요(이미 등록됐거나 캠페인 제한 500개 초과).'; }
      });
    } catch (error) {
      for (const o of part) { const r = out.get(o.ip); r.fail++; r.error = `구글: ${String(error?.message || error).slice(0, 200)}`; }
    }
  }
  return { results: out, campaigns: campaigns.length };
}

async function clickGuardGoogleRemove(customerId, resourceNames) {
  for (let i = 0; i < resourceNames.length; i += 1000) {
    const part = resourceNames.slice(i, i + 1000);
    const resp = await fetch(`${GOOGLE_ADS_BASE}/customers/${customerId}/campaignCriteria:mutate`, {
      method: 'POST', headers: await googleAdsHeaders(),
      body: JSON.stringify({ operations: part.map(name => ({ remove: name })), partialFailure: true }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) throw new Error(googleAdsErrorMessage(data, resp.status));
  }
}

/**
 * IP 여러 개를 차단 등록하고 click_guard_blocks에 기록합니다.
 * @param {{ip:string, clicks:number, reason:string}[]} candidates
 */
async function clickGuardBlockIps(site, candidates, source = 'auto') {
  const tenantId = site.tenant_id; const advertiserId = site.advertiser_id;
  const settings = siteSettingsFromRow(site);
  const ips = candidates.map(c => c.ip);
  const summary = { blocked: 0, failed: 0, naver: 'skipped', google: 'skipped', errors: [] };
  if (!ips.length) return summary;

  let naverResults = new Map();
  if (settings.blockNaver) {
    const credentials = await clickGuardNaverCredentials(tenantId, advertiserId);
    if (credentials) {
      try {
        const existing = naverExclusionMap(await naverApiRequest('GET', '/tool/ip-exclusions', {}, credentials));
        naverResults = await clickGuardNaverBlock(credentials, ips, existing);
        summary.naver = 'done';
      } catch (error) {
        summary.naver = 'failed'; summary.errors.push(`네이버 IP 제외 목록 조회 실패: ${error?.message || error}`);
        for (const ip of ips) naverResults.set(ip, { status: 'failed', error: `네이버: ${String(error?.message || error).slice(0, 200)}` });
      }
    }
  }
  let googleResults = new Map();
  if (settings.blockGoogle) {
    const customerId = await clickGuardGoogleCustomerId(tenantId, advertiserId);
    if (customerId) {
      try {
        const g = await clickGuardGoogleBlock(customerId, ips);
        googleResults = g.results; summary.google = g.campaigns ? 'done' : 'no_campaigns';
      } catch (error) {
        summary.google = 'failed'; summary.errors.push(`구글 캠페인 조회 실패: ${error?.message || error}`);
      }
    }
  }

  const expiresAt = new Date(Date.now() + settings.blockDays * 86_400_000).toISOString();
  for (const c of candidates) {
    const n = naverResults.get(c.ip);
    const g = googleResults.get(c.ip);
    const naverStatus = n ? n.status : 'skipped';
    const googleStatus = g ? googleBlockStatus(g.ok, g.fail) : 'skipped';
    const lastError = [n?.error, g?.error].filter(Boolean).join(' / ') || null;
    const anyBlocked = naverStatus === 'blocked' || googleStatus === 'blocked' || googleStatus === 'partial';
    if (anyBlocked) summary.blocked++; else summary.failed++;
    await pgPool.query(
      `INSERT INTO click_guard_blocks (tenant_id, advertiser_id, ip, reason, click_count, source, status, naver_status, naver_filter_id, google_status, google_criteria, last_error, expires_at, created_at, released_at)
       VALUES ($1,$2,$3,$4,$5,$6,$13,$7,$8,$9,$10,$11,$12, now(), NULL)
       ON CONFLICT (advertiser_id, ip) DO UPDATE SET reason=EXCLUDED.reason, click_count=EXCLUDED.click_count, source=EXCLUDED.source, status=EXCLUDED.status,
         naver_status=EXCLUDED.naver_status, naver_filter_id=COALESCE(EXCLUDED.naver_filter_id, click_guard_blocks.naver_filter_id),
         google_status=EXCLUDED.google_status, google_criteria=EXCLUDED.google_criteria, last_error=EXCLUDED.last_error,
         expires_at=EXCLUDED.expires_at, created_at=now(), released_at=NULL`,
      // 네이버·구글 어디에도 등록하지 못했으면 'failed'로 남겨 다음 확인 때 다시 시도합니다.
      [tenantId, advertiserId, c.ip, c.reason, c.clicks || 0, source, naverStatus, n?.filterId || null, googleStatus, JSON.stringify(g?.criteria || []), lastError || (anyBlocked ? null : '네이버·구글 광고 계정이 연결되어 있지 않아 등록하지 못했어요.'), expiresAt, anyBlocked ? 'active' : 'failed']
    );
  }
  return summary;
}

/** 차단 해제: 네이버 제외 목록과 구글 캠페인 제외 기준에서 지웁니다. */
async function clickGuardReleaseBlock(block) {
  const errors = [];
  if (block.naver_filter_id && block.naver_status === 'blocked') {
    const credentials = await clickGuardNaverCredentials(block.tenant_id, block.advertiser_id);
    if (credentials) {
      try { await naverApiRequest('DELETE', `/tool/ip-exclusions/${encodeURIComponent(block.naver_filter_id)}`, {}, credentials); }
      catch (error) { if (error?.httpStatus !== 404) errors.push(`네이버: ${error?.message || error}`); }
    }
  }
  const criteria = Array.isArray(block.google_criteria) ? block.google_criteria : [];
  if (criteria.length) {
    const customerId = await clickGuardGoogleCustomerId(block.tenant_id, block.advertiser_id);
    if (customerId) {
      try { await clickGuardGoogleRemove(customerId, criteria); }
      catch (error) { errors.push(`구글: ${error?.message || error}`); }
    }
  }
  await pgPool.query(
    `UPDATE click_guard_blocks SET status='released', released_at=now(), naver_status=CASE WHEN naver_status='blocked' THEN 'released' ELSE naver_status END,
       google_status=CASE WHEN google_status IN ('blocked','partial') THEN 'released' ELSE google_status END, google_criteria='[]'::jsonb, last_error=$2 WHERE id=$1`,
    [block.id, errors.length ? errors.join(' / ').slice(0, 500) : null]
  );
  return errors;
}

/** 광고주 한 곳: 의심 IP 판정 → 차단 등록. 결과를 사이트 행에 남깁니다. */
async function runClickGuardForSite(site) {
  const settings = siteSettingsFromRow(site);
  const since = new Date(Date.now() - settings.windowHours * 3_600_000).toISOString();
  const [ipRows, deviceRows, active] = await Promise.all([
    pgPool.query(
      `SELECT ip, COUNT(*)::int AS clicks, MAX(clicked_at) AS last_at FROM click_guard_clicks
       WHERE advertiser_id=$1 AND clicked_at >= $2 GROUP BY ip HAVING COUNT(*) >= $3 ORDER BY clicks DESC LIMIT 200`,
      [site.advertiser_id, since, settings.thresholdClicks]),
    pgPool.query(
      `SELECT device_id, COUNT(*)::int AS clicks, ARRAY_AGG(DISTINCT ip) AS ips FROM click_guard_clicks
       WHERE advertiser_id=$1 AND clicked_at >= $2 AND device_id IS NOT NULL GROUP BY device_id HAVING COUNT(*) >= $3 ORDER BY clicks DESC LIMIT 100`,
      [site.advertiser_id, since, settings.thresholdClicks]),
    pgPool.query(`SELECT ip FROM click_guard_blocks WHERE advertiser_id=$1 AND status='active'`, [site.advertiser_id]),
  ]);
  const suspicious = findSuspiciousIps({ ipRows: ipRows.rows, deviceRows: deviceRows.rows, settings, activeIps: active.rows.map(r => r.ip) });
  const result = { checkedAt: new Date().toISOString(), suspicious: suspicious.length, blocked: 0, failed: 0, errors: [] };
  if (settings.autoBlock && suspicious.length && (settings.blockNaver || settings.blockGoogle)) {
    const take = suspicious.slice(0, blockCapacity(active.rows.length));
    if (take.length < suspicious.length) result.errors.push(`차단 한도 때문에 ${suspicious.length - take.length}개 IP는 다음 확인 때 처리해요.`);
    const s = await clickGuardBlockIps(site, take, 'auto');
    result.blocked = s.blocked; result.failed = s.failed; result.errors.push(...s.errors);
  }
  await pgPool.query(`UPDATE click_guard_sites SET last_run_at=now(), last_run_result=$2 WHERE id=$1`, [site.id, JSON.stringify(result)]);
  return result;
}

let clickGuardRunning = false;
let clickGuardLastCleanupDay = '';
async function runClickGuardForAllSites() {
  if (!pgPool || clickGuardRunning) return;
  clickGuardRunning = true;
  try {
    await ensureClickGuardTables();
    // 최근 판정 기간 안에 클릭이 있었던 광고주만 봅니다(클릭이 없으면 DB 읽기도 하지 않음).
    const sites = await pgPool.query(
      `SELECT s.* FROM click_guard_sites s WHERE s.enabled = true AND EXISTS (
         SELECT 1 FROM click_guard_clicks c WHERE c.advertiser_id = s.advertiser_id AND c.clicked_at >= now() - make_interval(mins => $1))`,
      [CLICK_GUARD_RUN_MINUTES + 1]);
    for (const site of sites.rows) {
      try { await runClickGuardForSite(site); }
      catch (error) { console.error('[부정클릭차단] 판정 실패:', site.advertiser_id, error?.message || error); }
    }
    // 기간이 지난 차단 해제(한 번에 50개까지)
    const expired = await pgPool.query(`SELECT * FROM click_guard_blocks WHERE status='active' AND expires_at IS NOT NULL AND expires_at < now() ORDER BY expires_at LIMIT 50`);
    for (const block of expired.rows) {
      try { await clickGuardReleaseBlock(block); } catch (error) { console.error('[부정클릭차단] 자동 해제 실패:', block.ip, error?.message || error); }
    }
    // 하루 한 번: 보관 기간이 지난 클릭 기록 삭제
    const day = new Date().toISOString().slice(0, 10);
    if (clickGuardLastCleanupDay !== day) {
      clickGuardLastCleanupDay = day;
      const del = await pgPool.query(
        `DELETE FROM click_guard_clicks c USING click_guard_sites s
         WHERE c.advertiser_id = s.advertiser_id AND c.clicked_at < now() - make_interval(days => s.retention_days)`);
      // 사이트 설정이 지워진 광고주의 기록은 90일 뒤 삭제
      const orphan = await pgPool.query(
        `DELETE FROM click_guard_clicks c WHERE c.clicked_at < now() - interval '90 days'
         AND NOT EXISTS (SELECT 1 FROM click_guard_sites s WHERE s.advertiser_id = c.advertiser_id)`);
      if (del.rowCount || orphan.rowCount) console.log(`[부정클릭차단] 오래된 클릭 기록 ${del.rowCount + orphan.rowCount}건 삭제`);
    }
  } catch (error) {
    console.error('[부정클릭차단] 처리 오류:', error?.message || error);
  } finally {
    clickGuardRunning = false;
  }
}
function scheduleClickGuard() {
  setInterval(() => { void runClickGuardForAllSites(); }, CLICK_GUARD_RUN_MINUTES * 60_000);
  console.log(`[부정클릭차단] 스케줄러 시작 - ${CLICK_GUARD_RUN_MINUTES}분마다 의심 IP를 확인합니다.`);
}

/* ========================================================================
   렌트카 디비 (플러스 서비스 > 렌트카 디비, lib/rentcarLeads.mjs)
   -----------------------------------------------------------------------
   견적 사이트(rentcar/server.mjs)가 같은 DB의 rentcar_leads 에 저장한 상담 신청을 시트처럼 고치고, 사이트의 신청 받기를 켜고 끕니다.
   고객 연락처가 있어 회사 직원 중 '설정 관리' 권한이 있는 사람만 봅니다(홈페이지 문의와 같은 기준).
   ======================================================================== */
let rentcarTablesReady = false;
/** 날짜 열은 시간대에 밀리지 않게 글자로 읽습니다. */
const RENTCAR_LEAD_COLUMNS = "*, to_char(next_contact, 'YYYY-MM-DD') AS next_contact_text";
async function handleRentcarApi(req, res, pathname) {
  const send = (status, payload) => { sendJson(res, status, payload); return true; };
  const requester = req.requester;
  if (!requester) return send(401, { error: '인증이 필요합니다.' });
  if (requester.isAdvertiserAccount || automationPlanScope(requester).gated) return send(403, { error: '렌트카 디비는 회사 직원만 볼 수 있어요.' });
  if (denyUnlessPermitted(res, requester, 'settings.manage')) return true;
  if (!pgPool) return send(400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
  if (!rentcarTablesReady) {
    await pgPool.query(fs.readFileSync(path.join(baseDir, 'rentcar', 'schema.sql'), 'utf8'));
    rentcarTablesReady = true;
  }
  const by = cleanText(requester.name || requester.email || '', 100);

  if (pathname === '/api/rentcar/leads' && req.method === 'GET') {
    const [leads, partners, settings, staff] = await Promise.all([
      pgPool.query(`SELECT ${RENTCAR_LEAD_COLUMNS} FROM rentcar_leads ORDER BY created_at DESC, id DESC LIMIT 1000`),
      pgPool.query('SELECT id::text AS id, name, active FROM rentcar_partners ORDER BY id'),
      pgPool.query('SELECT leads_paused, updated_by, updated_at FROM rentcar_settings WHERE id = 1'),
      loadHrStaff(requester.tenantId),
    ]);
    const site = settings.rows[0] || {};
    return send(200, {
      leads: leads.rows.map(rentcarLeadView), partners: partners.rows, choices: RENTCAR_CHOICES,
      staff: [...new Set(staff.filter(s => s.active && s.name).map(s => s.name))],
      site: { paused: Boolean(site.leads_paused), updatedBy: site.updated_by || null, updatedAt: site.updated_at || null },
    });
  }
  // 시트에서 바꾼 칸을 한꺼번에 저장합니다. 저장할 수 없는 줄은 건너뛰고 이유를 돌려줍니다.
  if (pathname === '/api/rentcar/leads' && req.method === 'PATCH') {
    const updates = (await readJson(req))?.updates;
    if (!Array.isArray(updates) || !updates.length || updates.length > 1000 || updates.some(u => !/^\d{1,18}$/.test(String(u?.id)) || !u.patch || typeof u.patch !== 'object')) return send(400, { error: '바꿀 내용을 확인해 주세요.' });
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const ids = [...new Set(updates.map(u => String(u.id)))];
      const rows = new Map((await client.query('SELECT * FROM rentcar_leads WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [ids])).rows.map(r => [String(r.id), r]));
      const saved = new Map(); const errors = [];
      for (const u of updates) {
        const id = String(u.id); const current = rows.get(id);
        const plan = current ? planLeadUpdate(current, u.patch) : { error: '신청을 찾을 수 없어요. 다른 사람이 지웠을 수 있어요.' };
        if (plan.error) { errors.push({ id, error: plan.error }); continue; }
        const columns = Object.keys(plan.value); // planLeadUpdate가 정한 열 이름만 들어옵니다.
        if (!columns.length) continue;
        const sets = columns.map((c, i) => `${c}=$${i + 3}`);
        if (columns.includes('partner_id')) sets.push(plan.value.partner_id === null ? 'assigned_at=NULL' : 'assigned_at=now()');
        const r = await client.query(`UPDATE rentcar_leads SET ${sets.join(', ')}, handled_by=$2, handled_at=now() WHERE id=$1 RETURNING ${RENTCAR_LEAD_COLUMNS}`, [id, by, ...Object.values(plan.value)]);
        rows.set(id, r.rows[0]); saved.set(id, rentcarLeadView(r.rows[0]));
      }
      await client.query('COMMIT');
      return send(200, { leads: [...saved.values()], errors });
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  }
  // 전화 등으로 받은 신청을 직접 추가합니다. 업체 제공 동의가 없으므로 업체에 배정할 수 없습니다.
  if (pathname === '/api/rentcar/leads' && req.method === 'POST') {
    const plan = planManualLead(await readJson(req));
    if (plan.error) return send(400, { error: plan.error });
    const value = { ...plan.value, entry: MANUAL_ENTRY, consent_version: MANUAL_ENTRY, consent_partners: '[]', handled_by: by };
    const columns = Object.keys(value);
    const r = await pgPool.query(
      `INSERT INTO rentcar_leads (${columns.join(', ')}, handled_at, duplicate) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}, now(),
         EXISTS (SELECT 1 FROM rentcar_leads WHERE phone=$${columns.length + 1} AND created_at > now() - interval '30 days')) RETURNING ${RENTCAR_LEAD_COLUMNS}`,
      [...Object.values(value), value.phone]);
    return send(200, rentcarLeadView(r.rows[0]));
  }
  // 하우투카 사이트의 상담 신청 받기 켜기·끄기
  if (pathname === '/api/rentcar/site' && req.method === 'PATCH') {
    const paused = (await readJson(req))?.paused;
    if (typeof paused !== 'boolean') return send(400, { error: '잘못된 요청이에요.' });
    const r = await pgPool.query('UPDATE rentcar_settings SET leads_paused=$1, updated_by=$2, updated_at=now() WHERE id=1 RETURNING updated_at', [paused, by]);
    return send(200, { paused, updatedBy: by, updatedAt: r.rows[0]?.updated_at || null });
  }
  const leadMatch = pathname.match(/^\/api\/rentcar\/leads\/(\d{1,18})$/);
  // 고객이 삭제를 요청하면 신청을 지웁니다.
  if (leadMatch && req.method === 'DELETE') {
    await pgPool.query('DELETE FROM rentcar_leads WHERE id=$1', [leadMatch[1]]);
    return send(200, { ok: true });
  }
  if (pathname === '/api/rentcar/partners' && req.method === 'POST') {
    const name = cleanText((await readJson(req))?.name, 60);
    if (!name) return send(400, { error: '업체 이름을 적어 주세요.' });
    const r = await pgPool.query('INSERT INTO rentcar_partners (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING id::text AS id, name, active', [name]);
    return r.rows[0] ? send(200, r.rows[0]) : send(409, { error: '이미 등록한 업체예요.' });
  }
  const partnerMatch = pathname.match(/^\/api\/rentcar\/partners\/(\d{1,18})$/);
  if (partnerMatch && req.method === 'PATCH') {
    const active = (await readJson(req))?.active === true;
    const r = await pgPool.query('UPDATE rentcar_partners SET active=$2 WHERE id=$1 RETURNING id::text AS id, name, active', [partnerMatch[1], active]);
    return r.rows[0] ? send(200, r.rows[0]) : send(404, { error: '업체를 찾을 수 없어요.' });
  }
  return send(405, { error: '지원하지 않는 요청입니다.' });
}

/* ========================================================================
   소규모 백링크 자동화 (플러스 서비스 > 백링크 자동화, lib/backlinks.mjs)
   -----------------------------------------------------------------------
   회사 직원 전용. 채널(워드프레스 자동 발행 / 수동 채널) 등록 → 작업 신청(광고주 URL·키워드·이미지·채널)
   → 5분마다 도는 작업자가 글을 쓰고(Claude), 검토·승인된 글을 예약 시각에 워드프레스에 올리고,
   발행된 글에 광고주 링크가 살아 있는지 7일마다 확인합니다. 수동 채널은 글만 만들어 두고, 담당자가
   직접 올린 뒤 주소를 입력합니다.
   ======================================================================== */
let backlinkTablesReady = false;
async function ensureBacklinkTables() {
  if (backlinkTablesReady || !pgPool) return;
  const schemaSql = fs.readFileSync(path.join(baseDir, 'db', 'schema.sql'), 'utf8');
  const start = schemaSql.indexOf('CREATE TABLE IF NOT EXISTS backlink_channels');
  const end = schemaSql.indexOf('-- 백링크 자동화 끝');
  if (start >= 0 && end > start) await pgPool.query(schemaSql.slice(start, end));
  backlinkTablesReady = true;
}

function backlinkChannelView(row) {
  return {
    id: row.id, name: row.name, kind: row.kind, platform: row.platform, siteUrl: row.site_url,
    wpUsername: row.wp_username, hasPassword: Boolean(row.wp_app_password_encrypted), wpCategoryId: row.wp_category_id,
    enabled: row.enabled, notes: row.notes, lastTestAt: row.last_test_at, lastTestOk: row.last_test_ok, lastTestError: row.last_test_error,
    createdAt: row.created_at,
  };
}
function backlinkPostView(row, withHtml = false) {
  return {
    id: row.id, jobId: row.job_id, channelId: row.channel_id, channelName: row.channel_name || '(삭제된 채널)', channelKind: row.channel_kind || 'manual',
    channelPlatform: row.channel_platform || null, seq: row.seq, keyword: row.keyword, anchor: row.anchor, angle: row.angle,
    title: row.title, excerpt: row.excerpt, tags: row.tags || [], status: row.status, scheduledAt: row.scheduled_at,
    publishedAt: row.published_at, publishedUrl: row.published_url, attempts: row.attempts, lastError: row.last_error,
    linkStatus: row.link_status, linkCheckedAt: row.link_checked_at, ...(withHtml ? { html: row.html || '' } : {}),
  };
}
const BACKLINK_POST_SELECT = `SELECT p.*, c.name AS channel_name, c.kind AS channel_kind, c.platform AS channel_platform
  FROM backlink_posts p LEFT JOIN backlink_channels c ON c.id = p.channel_id`;

function wpAuthHeader(channel) {
  const pass = decryptSecret(channel.wp_app_password_encrypted);
  if (!channel.wp_username || !pass) throw new Error('워드프레스 아이디·응용 프로그램 비밀번호가 없습니다.');
  return `Basic ${Buffer.from(`${channel.wp_username}:${pass.replace(/\s+/g, '')}`).toString('base64')}`;
}
async function wpFetch(channel, pathPart, init = {}) {
  const base = wordpressApiBase(channel.site_url);
  if (!base) throw new Error('워드프레스 사이트 주소가 올바르지 않습니다.');
  await validateSsrfUrl(base);
  const res = await fetch(`${base}${pathPart}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { Authorization: wpAuthHeader(channel), ...(init.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`워드프레스 응답 오류(HTTP ${res.status}): ${cleanText(data?.message || '', 200) || '알 수 없는 오류'}`);
  return data;
}
async function testBacklinkChannel(channel) {
  let ok = false; let error = null;
  try {
    if (channel.kind !== 'wordpress') throw new Error('수동 채널은 연결 확인이 필요 없어요.');
    const me = await wpFetch(channel, '/users/me?context=edit');
    const caps = me?.capabilities || {};
    if (caps.publish_posts === false) throw new Error('이 계정은 글 발행 권한이 없습니다.');
    ok = true;
  } catch (e) { error = cleanText(e?.message || String(e), 300); }
  await pgPool.query('UPDATE backlink_channels SET last_test_at=now(), last_test_ok=$2, last_test_error=$3 WHERE id=$1', [channel.id, ok, error]);
  return { ok, error };
}

/** 글 하나를 Claude로 씁니다. */
async function generateBacklinkPost(post) {
  const jr = await pgPool.query('SELECT * FROM backlink_jobs WHERE id=$1', [post.job_id]);
  const job = jr.rows[0];
  if (!job) throw new Error('작업을 찾을 수 없습니다.');
  const ch = post.channel_id ? (await pgPool.query('SELECT name, platform, kind FROM backlink_channels WHERE id=$1', [post.channel_id])).rows[0] : null;
  const imgs = await pgPool.query('SELECT COUNT(*)::int AS n FROM backlink_images WHERE job_id=$1', [job.id]);
  const prev = await pgPool.query(`SELECT title FROM backlink_posts WHERE job_id=$1 AND id<>$2 AND title IS NOT NULL ORDER BY created_at`, [job.id, post.id]);
  const channelName = ch ? `${ch.name}${ch.kind === 'manual' && ch.platform ? ` (${MANUAL_PLATFORMS[ch.platform] || ch.platform})` : ' (워드프레스)'}` : '블로그';
  const prompt = buildArticlePrompt({ job, keyword: post.keyword, anchor: post.anchor, angle: post.angle, imageCount: imgs.rows[0].n, channelName, previousTitles: prev.rows.map(r => r.title) });
  const parsed = await callClaudeJson(BACKLINK_SYSTEM, prompt, BACKLINK_SCHEMA, { feature: 'backlink' });
  let html = ensureTargetLink(sanitizeArticleHtml(parsed.html), job.target_url, post.anchor);
  if (job.disclosure) html = `${disclosureHtml(job.brand_name)}\n${html}`;
  const title = cleanText(parsed.title || post.keyword, 120);
  const tags = (Array.isArray(parsed.tags) ? parsed.tags : []).map(t => cleanText(t, 30)).filter(Boolean).slice(0, 6);
  const next = job.require_review ? 'review' : 'scheduled';
  await pgPool.query(
    `UPDATE backlink_posts SET title=$2, excerpt=$3, html=$4, tags=$5, status=$6, last_error=NULL, updated_at=now() WHERE id=$1`,
    [post.id, title, cleanText(parsed.excerpt || '', 200), html, tags, next]
  );
}

/** 승인된 글을 워드프레스에 올립니다. 이미지는 미디어로 먼저 올리고 {{IMAGE_n}} 자리에 넣습니다. */
async function publishBacklinkPostToWordpress(post) {
  const ch = (await pgPool.query('SELECT * FROM backlink_channels WHERE id=$1', [post.channel_id])).rows[0];
  if (!ch) throw new Error('채널이 삭제됐습니다.');
  if (ch.kind !== 'wordpress') throw new Error('워드프레스 채널이 아닙니다.');
  const job = (await pgPool.query('SELECT brand_name, keywords FROM backlink_jobs WHERE id=$1', [post.job_id])).rows[0];
  const images = (await pgPool.query('SELECT id, name, mime, data FROM backlink_images WHERE job_id=$1 ORDER BY position', [post.job_id])).rows;
  const urls = []; let featured = null;
  for (const img of images) {
    const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg';
    const fileName = `${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const media = await wpFetch(ch, '/media', { method: 'POST', headers: { 'Content-Type': img.mime, 'Content-Disposition': `attachment; filename="${fileName}"` }, body: img.data });
    urls.push(media.source_url || null);
    if (!featured && media.id) featured = media.id;
  }
  const content = fillImagePlaceholders(post.html || '', urls, post.keyword || job?.brand_name || '');
  const body = { title: post.title, content, excerpt: post.excerpt || '', status: 'publish', ...(featured ? { featured_media: featured } : {}), ...(ch.wp_category_id ? { categories: [ch.wp_category_id] } : {}) };
  const created = await wpFetch(ch, '/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await pgPool.query(`UPDATE backlink_posts SET status='published', published_at=now(), published_url=$2, remote_id=$3, last_error=NULL, updated_at=now() WHERE id=$1`,
    [post.id, cleanText(created.link || '', 500) || null, created.id ? String(created.id) : null]);
}

/** 발행된 글 페이지를 열어 광고주 링크가 있는지 확인합니다(리다이렉트는 3번까지, 매번 내부망 차단 확인). */
async function checkBacklinkPostLink(post) {
  const job = (await pgPool.query('SELECT target_url FROM backlink_jobs WHERE id=$1', [post.job_id])).rows[0];
  let status = 'error'; let error = null;
  try {
    let url = post.published_url;
    let res;
    for (let i = 0; i < 4; i++) {
      await validateSsrfUrl(url);
      res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HowtomLinkCheck/1.0)' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url).toString(); continue; }
      break;
    }
    if (!res || !res.ok) throw new Error(`페이지 응답 HTTP ${res?.status ?? '?'}`);
    const text = (await res.text()).slice(0, 3_000_000);
    status = pageHasTargetLink(text, job.target_url) ? 'ok' : 'missing';
  } catch (e) { error = cleanText(e?.message || String(e), 300); }
  await pgPool.query(`UPDATE backlink_posts SET link_status=$2, link_checked_at=now(), last_error=CASE WHEN $3::text IS NULL THEN last_error ELSE $3 END WHERE id=$1`, [post.id, status, error]);
  return { status, error };
}

let backlinkWorkerRunning = false;
async function runBacklinkWorker() {
  if (backlinkWorkerRunning || !pgPool) return;
  backlinkWorkerRunning = true;
  try {
    await ensureBacklinkTables();
    // 멈춘 작업 되살리기(서버 재시작 등): 30분 넘게 작성 중/발행 중이면 다시 시도합니다.
    await pgPool.query(`UPDATE backlink_posts SET status='queued' WHERE status='generating' AND updated_at < now() - interval '30 minutes'`);
    await pgPool.query(`UPDATE backlink_posts SET status='scheduled' WHERE status='publishing' AND updated_at < now() - interval '30 minutes'`);
    // 1) 글 쓰기(한 번에 3개까지)
    if (ANTHROPIC_API_KEY) {
      const q = await pgPool.query(
        `UPDATE backlink_posts SET status='generating', attempts=attempts+1, updated_at=now() WHERE id IN (
           SELECT p.id FROM backlink_posts p JOIN backlink_jobs j ON j.id=p.job_id
            WHERE p.status='queued' AND j.status='active' ORDER BY p.scheduled_at NULLS FIRST LIMIT 3 FOR UPDATE OF p SKIP LOCKED)
         RETURNING *`);
      for (const post of q.rows) {
        try { await generateBacklinkPost(post); }
        catch (e) {
          const msg = cleanText(e?.message || String(e), 300);
          await pgPool.query(`UPDATE backlink_posts SET status=CASE WHEN attempts >= 3 THEN 'failed' ELSE 'queued' END, last_error=$2, updated_at=now() WHERE id=$1`, [post.id, msg]);
        }
      }
    }
    // 2) 예약 시각이 된 워드프레스 글 발행(한 번에 5개까지)
    const due = await pgPool.query(
      `UPDATE backlink_posts SET status='publishing', attempts=attempts+1, updated_at=now() WHERE id IN (
         SELECT p.id FROM backlink_posts p JOIN backlink_jobs j ON j.id=p.job_id JOIN backlink_channels c ON c.id=p.channel_id
          WHERE p.status='scheduled' AND p.scheduled_at <= now() AND j.status='active' AND c.kind='wordpress' AND c.enabled
          ORDER BY p.scheduled_at LIMIT 5 FOR UPDATE OF p SKIP LOCKED)
       RETURNING *`);
    for (const post of due.rows) {
      try { await publishBacklinkPostToWordpress(post); }
      catch (e) {
        const msg = cleanText(e?.message || String(e), 300);
        // 3번까지는 1시간 뒤 다시 시도합니다.
        await pgPool.query(`UPDATE backlink_posts SET status=CASE WHEN attempts >= 3 THEN 'failed' ELSE 'scheduled' END, scheduled_at=now() + interval '1 hour', last_error=$2, updated_at=now() WHERE id=$1`, [post.id, msg]);
      }
    }
    // 3) 링크 확인: 발행 10분 뒤 첫 확인, 그다음 7일마다(한 번에 20개까지)
    const checks = await pgPool.query(
      `SELECT p.* FROM backlink_posts p JOIN backlink_jobs j ON j.id=p.job_id
        WHERE p.status='published' AND p.published_url IS NOT NULL AND j.status <> 'canceled'
          AND COALESCE(p.published_at, p.updated_at) < now() - interval '10 minutes'
          AND (p.link_checked_at IS NULL OR p.link_checked_at < now() - ($1::int * interval '1 day'))
        ORDER BY p.link_checked_at NULLS FIRST LIMIT 20`, [BACKLINK_RECHECK_DAYS]);
    for (const post of checks.rows) await checkBacklinkPostLink(post);
  } catch (error) {
    console.error('[백링크] 작업자 오류:', error?.message || error);
  } finally {
    backlinkWorkerRunning = false;
  }
}
function scheduleBacklinkWorker() {
  setInterval(() => { void runBacklinkWorker(); }, BACKLINK_WORKER_MINUTES * 60_000);
  console.log(`[백링크] 작업자 시작 - ${BACKLINK_WORKER_MINUTES}분마다 글 작성·발행·링크 확인을 합니다.`);
}

/** /api/backlinks/* 처리. 처리했으면 true */
async function handleBacklinkApi(req, res, pathname) {
  const requester = req.requester;
  if (!requester) { sendJson(res, 401, { error: '인증이 필요합니다.' }); return true; }
  if (requester.isAdvertiserAccount || automationPlanScope(requester).gated) { sendJson(res, 403, { error: '백링크 자동화는 회사 직원만 쓸 수 있어요.' }); return true; }
  if (!hasPermission(requester, 'content.create')) { sendJson(res, 403, { error: '이 작업을 수행할 권한이 없습니다. (콘텐츠 제작 권한 필요)' }); return true; }
  await ensureBacklinkTables();
  const tenantId = await getCurrentTenantId();
  const method = req.method;
  const q = new URL(req.url, 'http://x').searchParams;
  const send = (status, payload) => { sendJson(res, status, payload); return true; };
  const canManageChannels = hasPermission(requester, 'settings.manage') || hasPermission(requester, 'automation.manage');

  // ── 채널 ──
  if (pathname === '/api/backlinks/channels' && method === 'GET') {
    const r = await pgPool.query('SELECT * FROM backlink_channels WHERE tenant_id=$1 ORDER BY enabled DESC, kind, name', [tenantId]);
    return send(200, { channels: r.rows.map(backlinkChannelView), canManageChannels, encryptionReady: Boolean(ENCRYPTION_KEY), aiReady: Boolean(ANTHROPIC_API_KEY) });
  }
  const readChannelBody = async (cur) => {
    const body = await readJson(req);
    const kind = (cur?.kind) || (body.kind === 'wordpress' ? 'wordpress' : body.kind === 'manual' ? 'manual' : null);
    if (!kind) return { error: '채널 종류를 골라 주세요.' };
    const name = cleanText(body.name ?? cur?.name ?? '', 60);
    if (!name) return { error: '채널 이름을 입력해 주세요.' };
    const siteUrl = body.siteUrl !== undefined ? (normalizeUrl(body.siteUrl) || null) : (cur?.site_url ?? null);
    if (kind === 'wordpress' && !siteUrl) return { error: '워드프레스 사이트 주소를 입력해 주세요.' };
    const platform = kind === 'manual' ? (MANUAL_PLATFORMS[body.platform] ? body.platform : (cur?.platform || 'other')) : null;
    const wpUsername = kind === 'wordpress' ? cleanText(body.wpUsername ?? cur?.wp_username ?? '', 80) || null : null;
    let wpPass = cur?.wp_app_password_encrypted ?? null;
    if (kind === 'wordpress' && typeof body.wpAppPassword === 'string' && body.wpAppPassword.trim()) {
      if (!ENCRYPTION_KEY) return { error: '서버 암호화 키(SECRET_ENCRYPTION_KEY)가 없어 비밀번호를 저장할 수 없어요.' };
      wpPass = encryptSecret(body.wpAppPassword.trim());
    }
    if (kind === 'wordpress' && (!wpUsername || !wpPass)) return { error: '워드프레스 아이디와 응용 프로그램 비밀번호를 입력해 주세요.' };
    const cat = Number(body.wpCategoryId ?? cur?.wp_category_id);
    return { value: { kind, name, siteUrl, platform, wpUsername, wpPass, wpCategoryId: Number.isInteger(cat) && cat > 0 ? cat : null,
      enabled: body.enabled !== undefined ? body.enabled !== false : (cur?.enabled ?? true), notes: cleanText(body.notes ?? cur?.notes ?? '', 300) || null } };
  };
  if (pathname === '/api/backlinks/channels' && method === 'POST') {
    if (!canManageChannels) return send(403, { error: '채널 등록은 설정·자동화 관리 권한이 있어야 해요.' });
    const parsed = await readChannelBody(null);
    if (parsed.error) return send(400, { error: parsed.error });
    const v = parsed.value;
    const r = await pgPool.query(
      `INSERT INTO backlink_channels (tenant_id, name, kind, platform, site_url, wp_username, wp_app_password_encrypted, wp_category_id, enabled, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [tenantId, v.name, v.kind, v.platform, v.siteUrl, v.wpUsername, v.wpPass, v.wpCategoryId, v.enabled, v.notes]);
    let channel = r.rows[0];
    if (channel.kind === 'wordpress') { await testBacklinkChannel(channel); channel = (await pgPool.query('SELECT * FROM backlink_channels WHERE id=$1', [channel.id])).rows[0]; }
    return send(200, { channel: backlinkChannelView(channel) });
  }
  const chMatch = pathname.match(/^\/api\/backlinks\/channels\/([0-9a-f-]{36})(\/test)?$/i);
  if (chMatch) {
    if (!canManageChannels) return send(403, { error: '채널 관리는 설정·자동화 관리 권한이 있어야 해요.' });
    const cur = (await pgPool.query('SELECT * FROM backlink_channels WHERE id=$1 AND tenant_id=$2', [chMatch[1], tenantId])).rows[0];
    if (!cur) return send(404, { error: '채널을 찾을 수 없습니다.' });
    if (chMatch[2] && method === 'POST') return send(200, await testBacklinkChannel(cur));
    if (!chMatch[2] && method === 'PUT') {
      const parsed = await readChannelBody(cur);
      if (parsed.error) return send(400, { error: parsed.error });
      const v = parsed.value;
      const r = await pgPool.query(
        `UPDATE backlink_channels SET name=$2, platform=$3, site_url=$4, wp_username=$5, wp_app_password_encrypted=$6, wp_category_id=$7, enabled=$8, notes=$9, updated_at=now()
          WHERE id=$1 RETURNING *`, [cur.id, v.name, v.platform, v.siteUrl, v.wpUsername, v.wpPass, v.wpCategoryId, v.enabled, v.notes]);
      return send(200, { channel: backlinkChannelView(r.rows[0]) });
    }
    if (!chMatch[2] && method === 'DELETE') {
      // 아직 안 올린 글은 취소하고 채널을 지웁니다(올린 글 기록은 남깁니다).
      await pgPool.query(`UPDATE backlink_posts SET status='canceled', updated_at=now() WHERE channel_id=$1 AND status IN ('queued','review','scheduled','failed')`, [cur.id]);
      await pgPool.query('DELETE FROM backlink_channels WHERE id=$1', [cur.id]);
      return send(200, { ok: true });
    }
  }

  // ── 작업 ──
  if (pathname === '/api/backlinks/jobs' && method === 'GET') {
    const params = [tenantId]; const clauses = ['j.tenant_id=$1'];
    const advertiserId = cleanText(q.get('advertiserId') || '', 60);
    if (advertiserId) { params.push(advertiserId); clauses.push(`j.advertiser_id::text=$${params.length}`); }
    if (!requester.isOwner && requester.advertiserIds) { params.push(requester.advertiserIds); clauses.push(`j.advertiser_id = ANY($${params.length}::uuid[])`); }
    const r = await pgPool.query(
      `SELECT j.*, a.name AS advertiser_name,
              (SELECT COUNT(*)::int FROM backlink_images i WHERE i.job_id=j.id) AS image_count,
              COALESCE((SELECT json_agg(json_build_object('status', p.status, 'link_status', p.link_status)) FROM backlink_posts p WHERE p.job_id=j.id), '[]') AS posts
         FROM backlink_jobs j LEFT JOIN advertisers a ON a.id=j.advertiser_id
        WHERE ${clauses.join(' AND ')} ORDER BY j.created_at DESC LIMIT 100`, params);
    return send(200, { jobs: r.rows.map(j => ({
      id: j.id, advertiserId: j.advertiser_id, advertiserName: j.advertiser_name || '', targetUrl: j.target_url, brandName: j.brand_name,
      keywords: j.keywords, status: j.status, postsPerChannel: j.posts_per_channel, intervalDays: j.interval_days, requireReview: j.require_review,
      disclosure: j.disclosure, imageCount: j.image_count, createdAt: j.created_at, createdBy: j.created_by, summary: summarizePosts(j.posts || []),
    })) });
  }
  if (pathname === '/api/backlinks/jobs' && method === 'POST') {
    const body = await readJson(req);
    const advertiserId = cleanText(body.advertiserId || '', 60);
    if (!advertiserId) return send(400, { error: '광고주를 골라 주세요.' });
    if (!canAccessAdvertiser(requester, advertiserId)) return send(403, { error: '이 광고주에 접근할 권한이 없습니다.' });
    const adv = (await pgPool.query('SELECT name FROM advertisers WHERE id::text=$1 AND tenant_id=$2', [advertiserId, tenantId])).rows[0];
    if (!adv) return send(404, { error: '광고주를 찾을 수 없습니다.' });
    const parsed = normalizeJobInput(body);
    if (parsed.error) return send(400, { error: parsed.error });
    const v = parsed.value;
    const chans = await pgPool.query('SELECT id, kind FROM backlink_channels WHERE tenant_id=$1 AND enabled AND id = ANY($2::uuid[])', [tenantId, v.channelIds]);
    if (chans.rows.length !== v.channelIds.length) return send(400, { error: '고른 채널 중 꺼져 있거나 없는 채널이 있어요. 새로고침해 주세요.' });
    const images = parseImages(body.images);
    const brandName = v.brandName || adv.name;
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const job = (await client.query(
        `INSERT INTO backlink_jobs (tenant_id, advertiser_id, target_url, brand_name, keywords, notes, posts_per_channel, interval_days, require_review, disclosure, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [tenantId, advertiserId, v.targetUrl, brandName, v.keywords, v.notes || null, v.postsPerChannel, v.intervalDays, v.requireReview, v.disclosure, requester.name || requester.email || null])).rows[0];
      for (const [i, img] of images.entries()) {
        await client.query('INSERT INTO backlink_images (job_id, position, name, mime, data) VALUES ($1,$2,$3,$4,$5)', [job.id, i, img.name, img.mime, img.bytes]);
      }
      const plan = planSchedule({ channelIds: v.channelIds, postsPerChannel: v.postsPerChannel, intervalDays: v.intervalDays });
      for (const [i, p] of plan.entries()) {
        const a = pickAngle(i, v.keywords, brandName, v.targetUrl);
        await client.query(`INSERT INTO backlink_posts (job_id, channel_id, seq, keyword, anchor, angle, scheduled_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [job.id, p.channelId, p.seq, a.keyword, a.anchor, a.angle, p.scheduledAt]);
      }
      await client.query('COMMIT');
      setTimeout(() => { void runBacklinkWorker(); }, 500);
      return send(200, { jobId: job.id, posts: plan.length, images: images.length, skippedImages: (Array.isArray(body.images) ? body.images.length : 0) - images.length });
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  }
  const loadJob = async (id) => {
    const j = (await pgPool.query('SELECT j.*, a.name AS advertiser_name FROM backlink_jobs j LEFT JOIN advertisers a ON a.id=j.advertiser_id WHERE j.id=$1 AND j.tenant_id=$2', [id, tenantId])).rows[0];
    if (!j || !canAccessAdvertiser(requester, String(j.advertiser_id))) return null;
    return j;
  };
  const jobMatch = pathname.match(/^\/api\/backlinks\/jobs\/([0-9a-f-]{36})(\/status)?$/i);
  if (jobMatch) {
    const job = await loadJob(jobMatch[1]);
    if (!job) return send(404, { error: '작업을 찾을 수 없습니다.' });
    if (!jobMatch[2] && method === 'GET') {
      const posts = await pgPool.query(`${BACKLINK_POST_SELECT} WHERE p.job_id=$1 ORDER BY p.scheduled_at, p.seq`, [job.id]);
      const images = await pgPool.query('SELECT id, name, mime, position FROM backlink_images WHERE job_id=$1 ORDER BY position', [job.id]);
      return send(200, {
        job: { id: job.id, advertiserId: job.advertiser_id, advertiserName: job.advertiser_name || '', targetUrl: job.target_url, brandName: job.brand_name, keywords: job.keywords,
          notes: job.notes, status: job.status, postsPerChannel: job.posts_per_channel, intervalDays: job.interval_days, requireReview: job.require_review, disclosure: job.disclosure, createdAt: job.created_at, createdBy: job.created_by },
        images: images.rows.map(i => ({ id: i.id, name: i.name, mime: i.mime, position: i.position })),
        posts: posts.rows.map(p => backlinkPostView(p, true)),
      });
    }
    if (jobMatch[2] && method === 'POST') {
      const body = await readJson(req);
      const status = ['active', 'paused', 'canceled'].includes(body.status) ? body.status : null;
      if (!status) return send(400, { error: '상태 값이 올바르지 않습니다.' });
      if (job.status === 'canceled') return send(400, { error: '취소한 작업은 다시 켤 수 없어요.' });
      await pgPool.query('UPDATE backlink_jobs SET status=$2, updated_at=now() WHERE id=$1', [job.id, status]);
      if (status === 'canceled') await pgPool.query(`UPDATE backlink_posts SET status='canceled', updated_at=now() WHERE job_id=$1 AND status IN ('queued','review','scheduled','failed')`, [job.id]);
      return send(200, { ok: true });
    }
  }
  const imgMatch = pathname.match(/^\/api\/backlinks\/images\/([0-9a-f-]{36})$/i);
  if (imgMatch && method === 'GET') {
    const r = (await pgPool.query('SELECT i.mime, i.data, j.advertiser_id FROM backlink_images i JOIN backlink_jobs j ON j.id=i.job_id WHERE i.id=$1 AND j.tenant_id=$2', [imgMatch[1], tenantId])).rows[0];
    if (!r || !canAccessAdvertiser(requester, String(r.advertiser_id))) return send(404, { error: '이미지를 찾을 수 없습니다.' });
    res.writeHead(200, { 'Content-Type': r.mime, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(r.data);
    return true;
  }

  // ── 글 ──
  const postMatch = pathname.match(/^\/api\/backlinks\/posts\/([0-9a-f-]{36})(?:\/(approve|regenerate|publish-now|manual-published|check-link|cancel))?$/i);
  if (postMatch) {
    const post = (await pgPool.query(`${BACKLINK_POST_SELECT} WHERE p.id=$1`, [postMatch[1]])).rows[0];
    const job = post ? await loadJob(post.job_id) : null;
    if (!post || !job) return send(404, { error: '글을 찾을 수 없습니다.' });
    const action = postMatch[2] || '';
    const body = method === 'GET' ? {} : await readJson(req);
    const reload = async () => backlinkPostView((await pgPool.query(`${BACKLINK_POST_SELECT} WHERE p.id=$1`, [post.id])).rows[0], true);
    const editable = ['review', 'scheduled', 'failed'].includes(post.status);
    if (!action && method === 'PUT') {
      if (!editable) return send(400, { error: '지금 상태에서는 글을 고칠 수 없어요.' });
      const title = cleanText(body.title ?? post.title ?? '', 120);
      if (!title) return send(400, { error: '제목을 입력해 주세요.' });
      const html = sanitizeArticleHtml(body.html ?? post.html ?? '');
      if (countTargetLinks(html, job.target_url) < 1) return send(400, { error: '본문에 광고주 링크가 없어요. 링크를 1개 넣어 주세요.' });
      await pgPool.query('UPDATE backlink_posts SET title=$2, html=$3, updated_at=now() WHERE id=$1', [post.id, title, html]);
      return send(200, { post: await reload() });
    }
    if (action === 'approve' && method === 'POST') {
      if (post.status !== 'review' && post.status !== 'failed') return send(400, { error: '검토 필요·실패 상태의 글만 승인할 수 있어요.' });
      if (!post.html) return send(400, { error: '아직 글이 없어요. 다시 쓰기를 눌러 주세요.' });
      await pgPool.query(`UPDATE backlink_posts SET status='scheduled', attempts=0, last_error=NULL, scheduled_at=GREATEST(COALESCE(scheduled_at, now()), now()), updated_at=now() WHERE id=$1`, [post.id]);
      return send(200, { post: await reload() });
    }
    if (action === 'regenerate' && method === 'POST') {
      if (!['review', 'scheduled', 'failed'].includes(post.status)) return send(400, { error: '지금 상태에서는 다시 쓸 수 없어요.' });
      await pgPool.query(`UPDATE backlink_posts SET status='queued', attempts=0, last_error=NULL, updated_at=now() WHERE id=$1`, [post.id]);
      setTimeout(() => { void runBacklinkWorker(); }, 300);
      return send(200, { post: await reload() });
    }
    if (action === 'publish-now' && method === 'POST') {
      if (post.channel_kind !== 'wordpress') return send(400, { error: '수동 채널은 직접 올린 뒤 주소를 입력해 주세요.' });
      if (post.status !== 'scheduled' && post.status !== 'review' && post.status !== 'failed') return send(400, { error: '지금 상태에서는 발행할 수 없어요.' });
      if (!post.html) return send(400, { error: '아직 글이 없어요.' });
      await pgPool.query(`UPDATE backlink_posts SET status='publishing', attempts=attempts+1, updated_at=now() WHERE id=$1`, [post.id]);
      try { await publishBacklinkPostToWordpress(post); }
      catch (e) {
        const msg = cleanText(e?.message || String(e), 300);
        await pgPool.query(`UPDATE backlink_posts SET status='failed', last_error=$2, updated_at=now() WHERE id=$1`, [post.id, msg]);
        return send(502, { error: msg });
      }
      return send(200, { post: await reload() });
    }
    if (action === 'manual-published' && method === 'POST') {
      const url = normalizeUrl(body.url);
      if (!url) return send(400, { error: '올린 글의 주소를 정확히 입력해 주세요.' });
      if (!['review', 'scheduled', 'failed', 'published'].includes(post.status)) return send(400, { error: '지금 상태에서는 주소를 입력할 수 없어요.' });
      await pgPool.query(`UPDATE backlink_posts SET status='published', published_url=$2, published_at=COALESCE(published_at, now()), link_status=NULL, link_checked_at=NULL, last_error=NULL, updated_at=now() WHERE id=$1`, [post.id, url]);
      return send(200, { post: await reload() });
    }
    if (action === 'check-link' && method === 'POST') {
      if (!post.published_url) return send(400, { error: '발행 주소가 없어요.' });
      await checkBacklinkPostLink(post);
      return send(200, { post: await reload() });
    }
    if (action === 'cancel' && method === 'POST') {
      if (!['queued', 'review', 'scheduled', 'failed'].includes(post.status)) return send(400, { error: '지금 상태에서는 취소할 수 없어요.' });
      await pgPool.query(`UPDATE backlink_posts SET status='canceled', updated_at=now() WHERE id=$1`, [post.id]);
      return send(200, { post: await reload() });
    }
  }
  return send(404, { error: '없는 주소입니다.' });
}

/** 이 계정이 부정클릭차단을 쓸 수 있는지(광고주 계정·광고주 1곳 팀원은 구독 확인, 내부 직원은 항상) */
async function clickGuardPlanStatus(requester) {
  const { gated, advertiserId } = automationPlanScope(requester);
  if (!gated) return { gated: false, allowed: true };
  if (!advertiserId || !pgPool) return { gated: true, allowed: false };
  try {
    const sub = await pgPool.query('SELECT entitlements, status FROM advertiser_subscriptions WHERE advertiser_id = $1', [advertiserId]);
    return { gated: true, allowed: clickGuardAllowedFor(sub.rows[0]) };
  } catch (error) {
    console.error('[부정클릭차단] 구독 확인 실패:', error?.message || error);
    return { gated: true, allowed: false };
  }
}

async function ensureClickGuardSite(tenantId, advertiserId) {
  await ensureClickGuardTables();
  const existing = await pgPool.query('SELECT * FROM click_guard_sites WHERE advertiser_id=$1 AND tenant_id=$2', [advertiserId, tenantId]);
  if (existing.rows.length) return existing.rows[0];
  const insert = await pgPool.query(
    `INSERT INTO click_guard_sites (tenant_id, advertiser_id, site_key) VALUES ($1,$2,$3)
     ON CONFLICT (advertiser_id) DO UPDATE SET updated_at = click_guard_sites.updated_at RETURNING *`,
    [tenantId, advertiserId, makeSiteKey(crypto.randomBytes)]
  );
  return insert.rows[0];
}

/** 부정클릭차단 화면 데이터 */
async function loadClickGuardOverview(tenantId, advertiserId) {
  const site = await ensureClickGuardSite(tenantId, advertiserId);
  const settings = siteSettingsFromRow(site);
  const since = new Date(Date.now() - settings.windowHours * 3_600_000).toISOString();
  const [daily, top, blocks, media, sub] = await Promise.all([
    pgPool.query(
      `SELECT to_char(clicked_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS day, media, COUNT(*)::int AS clicks, COUNT(DISTINCT ip)::int AS ips
       FROM click_guard_clicks WHERE advertiser_id=$1 AND clicked_at >= now() - interval '14 days' GROUP BY 1, 2 ORDER BY 1`, [advertiserId]),
    pgPool.query(
      `SELECT ip, COUNT(*)::int AS clicks, COUNT(DISTINCT device_id)::int AS devices, BOOL_OR(is_mobile) AS mobile,
              ARRAY_AGG(DISTINCT media) AS media, MAX(clicked_at) AS last_at,
              (ARRAY_AGG(keyword ORDER BY clicked_at DESC) FILTER (WHERE keyword IS NOT NULL))[1] AS keyword
       FROM click_guard_clicks WHERE advertiser_id=$1 AND clicked_at >= $2 GROUP BY ip HAVING COUNT(*) >= 2 ORDER BY clicks DESC, last_at DESC LIMIT 50`,
      [advertiserId, since]),
    pgPool.query(`SELECT id, ip, reason, click_count, source, status, naver_status, google_status, last_error, expires_at, created_at, released_at
                  FROM click_guard_blocks WHERE advertiser_id=$1 ORDER BY created_at DESC LIMIT 200`, [advertiserId]),
    pgPool.query(`SELECT channel, status FROM media_accounts WHERE tenant_id=$1 AND advertiser_id=$2 AND channel IN ('naver','google')`, [tenantId, advertiserId]),
    pgPool.query('SELECT entitlements, status FROM advertiser_subscriptions WHERE advertiser_id = $1', [advertiserId]),
  ]);
  const activeIps = new Set(blocks.rows.filter(b => b.status === 'active').map(b => b.ip));
  const connected = ch => media.rows.some(r => r.channel === ch && r.status === 'connected');
  return {
    siteKey: site.site_key,
    settings,
    lastRunAt: site.last_run_at,
    lastRunResult: site.last_run_result,
    subscribed: clickGuardAllowedFor(sub.rows[0]),
    connections: { naver: connected('naver'), google: connected('google') && googleAdsConfigured() },
    daily: daily.rows,
    suspects: top.rows.map(r => ({ ...r, blocked: activeIps.has(r.ip), overThreshold: Number(r.clicks) >= settings.thresholdClicks })),
    blocks: blocks.rows,
  };
}

/* ========================================================================
   네이버 순위 입찰 - 제안만 (lib/naverBidding.mjs)
   -----------------------------------------------------------------------
   설정한 키워드마다 현재 입찰가(GET /ncc/keywords, /ncc/adgroups), 목표 순위의 예상 입찰가
   (POST /estimate/average-position-bid/id), 어제 평균 노출순위(/stats avgRnk)를 읽어
   제안 입찰가를 계산합니다. 네이버 입찰가는 바꾸지 않습니다.
   ======================================================================== */
async function loadNaverBidSuggestions({ tenantId, advertiserId }) {
  const targetsRes = await pgPool.query(
    `SELECT * FROM naver_bid_targets WHERE tenant_id=$1 AND advertiser_id=$2 AND enabled = true ORDER BY updated_at DESC LIMIT $3`,
    [tenantId, advertiserId, MAX_TARGETS_PER_ADVERTISER]
  );
  const targets = targetsRes.rows;
  const yesterday = kstYesterdayDate();
  if (!targets.length) return { checkedAt: new Date().toISOString(), rankDate: yesterday, items: [], errors: [] };
  let account = null;
  try { account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver'); } catch { account = null; }
  if (!account || account.status !== 'connected' || !account.api_key || !account.secret_key) {
    throw Object.assign(new Error('이 광고주는 네이버 검색광고 계정이 연결되어 있지 않아요.'), { status: 400 });
  }
  const credentials = { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
  const errors = [];

  // 1) 현재 입찰가: 광고그룹별 키워드 목록 + 광고그룹 입찰가(광고그룹 입찰가를 쓰는 키워드용)
  const keywordById = new Map();
  const adgroupBid = new Map();
  const adgroupIds = [...new Set(targets.map(t => t.adgroup_id).filter(Boolean))];
  await mapWithConcurrency(adgroupIds, 3, async agid => {
    try {
      const [kws, ag] = await Promise.all([
        naverApiRequest('GET', '/ncc/keywords', { nccAdgroupId: agid }, credentials),
        naverApiRequest('GET', `/ncc/adgroups/${agid}`, {}, credentials),
      ]);
      for (const k of Array.isArray(kws) ? kws : []) if (k?.nccKeywordId) keywordById.set(String(k.nccKeywordId), k);
      if (ag && ag.bidAmt !== undefined) adgroupBid.set(agid, ag.bidAmt);
    } catch (error) {
      errors.push(`광고그룹 ${agid} 현재 입찰가 조회 실패: ${error?.message || error}`);
    }
  });
  for (const t of targets.filter(t => !keywordById.has(t.keyword_id))) {
    try {
      const k = await naverApiRequest('GET', `/ncc/keywords/${t.keyword_id}`, {}, credentials);
      if (k?.nccKeywordId) {
        keywordById.set(String(k.nccKeywordId), k);
        if (k.useGroupBidAmt && k.nccAdgroupId && !adgroupBid.has(k.nccAdgroupId)) {
          const ag = await naverApiRequest('GET', `/ncc/adgroups/${k.nccAdgroupId}`, {}, credentials).catch(() => null);
          if (ag && ag.bidAmt !== undefined) adgroupBid.set(k.nccAdgroupId, ag.bidAmt);
        }
      }
    } catch (error) {
      errors.push(`키워드 "${t.keyword || t.keyword_id}" 현재 입찰가 조회 실패: ${error?.message || error}`);
    }
  }

  // 2) 목표 순위 예상 입찰가: 기기별로 50개씩
  const estimateByDevice = { PC: new Map(), MOBILE: new Map() };
  for (const device of ['PC', 'MOBILE']) {
    const list = targets.filter(t => t.device === device);
    for (const part of chunk(list, 50)) {
      try {
        const data = await naverApiRequest('POST', '/estimate/average-position-bid/id', {}, credentials, {
          device, items: part.map(t => ({ key: t.keyword_id, position: Number(t.target_rank) })),
        });
        for (const [id, bid] of parsePositionBidEstimate(data)) estimateByDevice[device].set(id, bid);
      } catch (error) {
        errors.push(`${device === 'PC' ? 'PC' : '모바일'} 예상 입찰가 조회 실패: ${error?.message || error}`);
      }
    }
  }

  // 3) 어제 평균 노출순위(PC·모바일 합산)
  const rankById = new Map();
  const uniqueIds = [...new Set(targets.map(t => t.keyword_id))];
  await mapWithConcurrency(uniqueIds, 3, async id => {
    const data = await naverApiRequest('GET', '/stats', {
      id, fields: JSON.stringify(['impCnt', 'avgRnk']), timeRange: JSON.stringify({ since: yesterday, until: yesterday }),
    }, credentials).catch(() => null);
    const row = Array.isArray(data?.data) ? data.data[0] : null;
    const rank = Number(row?.avgRnk);
    if (row && Number(row.impCnt) > 0 && Number.isFinite(rank) && rank > 0) rankById.set(id, rank);
  });

  const items = targets.map(t => {
    const kw = keywordById.get(t.keyword_id) || null;
    const currentBid = kw ? effectiveKeywordBid(kw, adgroupBid.get(kw.nccAdgroupId || t.adgroup_id)) : null;
    const estimateBid = estimateByDevice[t.device]?.get(t.keyword_id) ?? null;
    const avgRank = rankById.get(t.keyword_id) ?? null;
    const s = computeBidSuggestion({ currentBid, estimateBid, avgRank, targetRank: Number(t.target_rank), maxBid: Number(t.max_bid), maxChangePct: Number(t.max_change_pct), maxChangeWon: t.max_change_won == null ? null : Number(t.max_change_won) });
    return {
      keywordId: t.keyword_id, keyword: t.keyword || kw?.keyword || t.keyword_id, adgroupName: t.adgroup_name || '', campaignName: t.campaign_name || '',
      device: t.device, targetRank: Number(t.target_rank), maxBid: Number(t.max_bid), maxChangeWon: t.max_change_won == null ? null : Number(t.max_change_won),
      currentBid, usesGroupBid: Boolean(kw?.useGroupBidAmt), keywordOff: Boolean(kw?.userLock), found: Boolean(kw),
      estimateBid, avgRank, ...s,
    };
  });
  return { checkedAt: new Date().toISOString(), rankDate: yesterday, items, errors: errors.slice(0, 20) };
}

/* 네이버 공식 평균 노출순위(/stats avgRnk) 최근 7일 - 목표를 정한 키워드만.
   네이버는 실시간 순위를 주지 않고 하루 평균(어제까지)만 주므로, 같은 날에는 1시간 동안 기억해 둡니다.
   읽기 전용이고 입찰가는 바꾸지 않습니다. */
const naverRankHistoryCache = new Map();
const NAVER_RANK_CACHE_MS = 60 * 60 * 1000;
async function loadNaverOfficialRanks({ tenantId, advertiserId, refresh = false }) {
  const until = kstYesterdayDate();
  const since = addDays(until, -(RANK_HISTORY_DAYS - 1));
  const cacheKey = `${tenantId}|${advertiserId}|${until}`;
  const cached = naverRankHistoryCache.get(cacheKey);
  const targetsRes = await pgPool.query(
    `SELECT DISTINCT keyword_id FROM naver_bid_targets WHERE tenant_id=$1 AND advertiser_id=$2 LIMIT $3`,
    [tenantId, advertiserId, MAX_TARGETS_PER_ADVERTISER]
  );
  const ids = targetsRes.rows.map(r => String(r.keyword_id)).filter(Boolean);
  if (!ids.length) return { checkedAt: new Date().toISOString(), since, until, ranks: {}, errors: [] };
  if (!refresh && cached && Date.now() - cached.at < NAVER_RANK_CACHE_MS && ids.every(id => cached.value.ranks[id])) {
    return { ...cached.value, ranks: Object.fromEntries(ids.map(id => [id, cached.value.ranks[id]])) };
  }
  let account = null;
  try { account = await pgGetMediaAccountForSync(tenantId, advertiserId, 'naver'); } catch { account = null; }
  if (!account || account.status !== 'connected' || !account.api_key || !account.secret_key) {
    throw Object.assign(new Error('이 광고주는 네이버 검색광고 계정이 연결되어 있지 않아요.'), { status: 400 });
  }
  const credentials = { customerId: account.account_id, apiKey: account.api_key, secretKey: account.secret_key };
  const errors = [];
  const ranks = {};
  const fetchStats = (id, from, to, daily) => naverApiRequest('GET', '/stats', {
    id, fields: JSON.stringify(['impCnt', 'avgRnk']), timeRange: JSON.stringify({ since: from, until: to }), ...(daily ? { timeIncrement: '1' } : {}),
  }, credentials);
  await mapWithConcurrency(ids, 3, async id => {
    try {
      const data = await fetchStats(id, since, until, true);
      const rows = Array.isArray(data?.data) ? data.data : [];
      if (!rows.length || rows.some(r => r.dateStart || r.date)) {
        ranks[id] = normalizeRankRows(rows);
      } else {
        // 일별로 나눠 주지 않는 계정: 어제와 그제만 하루씩 따로 묻습니다.
        const days = [];
        for (const day of [addDays(until, -1), until]) {
          const one = await fetchStats(id, day, day, false).catch(() => null);
          days.push(...normalizeRankRows(Array.isArray(one?.data) ? one.data : [], day));
        }
        ranks[id] = days;
      }
    } catch (error) {
      ranks[id] = [];
      if (errors.length < 10) errors.push(`키워드 ${id} 평균 순위 조회 실패: ${error?.message || error}`);
    }
  });
  const value = { checkedAt: new Date().toISOString(), since, until, ranks, errors };
  if (!errors.length) naverRankHistoryCache.set(cacheKey, { at: Date.now(), value });
  if (naverRankHistoryCache.size > 500) naverRankHistoryCache.delete(naverRankHistoryCache.keys().next().value);
  return value;
}

/* ========================================================================
   네이버 비즈머니 감시 (lib/naverBizmoney.mjs)
   -----------------------------------------------------------------------
   연결된 네이버 계정마다 GET /billing/bizmoney(읽기 전용)로 잔액을 확인하고,
   0원이 된 순간과 다시 충전된 순간에만 AI 추천·조치 > 처리 기록에 남깁니다.
   광고 설정은 아무것도 바꾸지 않습니다.
   ======================================================================== */
let naverBizmoneyCheckRunning = false;
async function checkNaverBizmoneyForAllAccounts(trigger = 'scheduled') {
  const summary = { checked: 0, exhausted: 0, recorded: 0, failed: 0 };
  if (!pgPool) return summary;
  if (naverBizmoneyCheckRunning) return { ...summary, skipped: '이미 확인 중이에요.' };
  naverBizmoneyCheckRunning = true;
  try {
    const accounts = await pgQueryWithRetry(NAVER_BIZMONEY_ACCOUNTS_SQL, [], { maxAttempts: 3, label: 'naver bizmoney accounts' });
    for (const acc of accounts.rows) {
      let parsed = null;
      try {
        const credentials = { customerId: acc.account_id, apiKey: decryptSecret(acc.api_key_encrypted), secretKey: decryptSecret(acc.secret_key_encrypted) };
        if (!credentials.apiKey || !credentials.secretKey) throw new Error('네이버 API 키를 읽지 못했습니다.');
        parsed = parseBizmoneyResponse(await naverApiRequest('GET', '/billing/bizmoney', {}, credentials));
        if (!parsed) throw new Error('비즈머니 잔액을 읽지 못했습니다.');
      } catch (error) {
        summary.failed++;
        const message = String(error?.message || error).slice(0, 500);
        console.error(`[네이버 비즈머니] 확인 실패 - ${acc.advertiser_name}(${acc.account_id}):`, message);
        await pgPool.query(NAVER_BIZMONEY_ERROR_SQL, [acc.tenant_id, acc.advertiser_id, acc.account_id, message]).catch(() => {});
        continue;
      }
      summary.checked++;
      const empty = isBizmoneyEmpty(parsed.balance);
      if (empty) summary.exhausted++;
      // 처음 확인하는 계정(상태 행 없음)은 prev=null → 이미 0원이면 바로 기록합니다.
      const prev = acc.exhausted === null || acc.exhausted === undefined ? null : { exhausted: acc.exhausted };
      const event = bizmoneyTransition(prev, parsed.balance);
      if (event !== 'none') {
        const rec = bizmoneyRunRecord({ event, balance: parsed.balance, advertiserName: acc.advertiser_name, accountId: acc.account_id });
        try {
          await pgPool.query(
            `INSERT INTO automation_runs (tenant_id, rule_id, rule_type, rule_name, advertiser_id, trigger, status, error, result, finished_at)
             VALUES ($1,NULL,$2,$3,$4,$5,$6,$7,$8,now())`,
            [acc.tenant_id, NAVER_BIZMONEY_RUN_TYPE, rec.ruleName, acc.advertiser_id, trigger === 'manual' ? 'manual' : 'scheduled', rec.status, rec.error, JSON.stringify(rec.result)]
          );
          summary.recorded++;
          console.log(`[네이버 비즈머니] ${acc.advertiser_name}(${acc.account_id}) ${event === 'exhausted' ? '잔액 0원 → 처리 기록에 남김' : `충전 확인(₩${parsed.balance}) → 처리 기록에 남김`}`);
        } catch (error) {
          // 기록을 못 남겼으면 상태도 바꾸지 않아 다음 확인 때 다시 기록을 시도합니다.
          console.error('[네이버 비즈머니] 처리 기록 실패:', error?.message || error);
          continue;
        }
      }
      await pgPool.query(NAVER_BIZMONEY_UPSERT_SQL, [acc.tenant_id, acc.advertiser_id, acc.account_id, parsed.balance, parsed.budgetLock, empty])
        .catch(error => console.error('[네이버 비즈머니] 상태 저장 실패:', error?.message || error));
    }
  } catch (error) {
    console.error('[네이버 비즈머니] 확인 오류:', error?.message || error);
  } finally {
    naverBizmoneyCheckRunning = false;
  }
  return summary;
}

let lastBizmoneyCheckKey = '';
function scheduleNaverBizmoneyCheck() {
  setInterval(() => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: 'numeric', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (type) => parts.find(p => p.type === type)?.value;
    const minute = Number(get('minute'));
    const key = `${get('year')}-${get('month')}-${get('day')}-${get('hour')}-${minute}`;
    if (!BIZMONEY_CHECK_MINUTES.includes(minute) || lastBizmoneyCheckKey === key) return;
    lastBizmoneyCheckKey = key;
    checkNaverBizmoneyForAllAccounts('scheduled').catch(error => console.error('[네이버 비즈머니] 처리되지 않은 오류:', error?.message || error));
  }, 60_000);
  console.log(`[네이버 비즈머니] 감시 시작 - 매시 ${BIZMONEY_CHECK_MINUTES.join('·')}분에 잔액을 확인합니다.`);
}

/* 구글 잔여예산 (lib/googleBudget.mjs): 연결된 구글 계정마다 계정 예산의 한도·사용액을 읽기만 합니다. */
let googleBudgetCheckRunning = false;
async function checkGoogleBudgetForAllAccounts() {
  if (!pgPool || !googleAdsConfigured() || googleBudgetCheckRunning) return;
  googleBudgetCheckRunning = true;
  const counts = { limited: 0, unlimited: 0, none: 0, failed: 0 };
  try {
    const accounts = await pgQueryWithRetry(GOOGLE_BUDGET_ACCOUNTS_SQL, [], { maxAttempts: 3, label: 'google budget accounts' });
    for (const acc of accounts.rows) {
      try {
        const customerId = normalizeGoogleCustomerId(acc.account_id);
        const [customerRows, budgetRows] = await withTimeout(
          Promise.all([googleAdsSearch(customerId, GOOGLE_CUSTOMER_QUERY), googleAdsSearch(customerId, GOOGLE_BUDGET_QUERY)]), 60_000, '[구글 잔여예산]');
        const customer = customerRows[0]?.customer || {};
        const budget = summarizeGoogleBudget(budgetRows, accountLocalTime(customer.timeZone));
        await pgPool.query(GOOGLE_BUDGET_UPSERT_SQL, [acc.tenant_id, acc.advertiser_id, acc.account_id, budget.state, customer.currencyCode || null, budget.limit, budget.used, budget.remaining]);
        counts[budget.state]++;
      } catch (error) {
        counts.failed++;
        const message = String(error?.message || error).slice(0, 500);
        console.error(`[구글 잔여예산] 확인 실패 - ${acc.advertiser_name}(${acc.account_id}):`, message);
        await pgPool.query(GOOGLE_BUDGET_ERROR_SQL, [acc.tenant_id, acc.advertiser_id, acc.account_id, message]).catch(() => {});
      }
    }
    console.log(`[구글 잔여예산] 확인 완료 - 한도 있음 ${counts.limited} · 무제한 ${counts.unlimited} · 계정 예산 없음 ${counts.none} · 실패 ${counts.failed}`);
  } catch (error) {
    console.error('[구글 잔여예산] 확인 오류:', error?.message || error);
  } finally {
    googleBudgetCheckRunning = false;
  }
}

let lastGoogleBudgetCheckKey = '';
function scheduleGoogleBudgetCheck() {
  // 배포 직후에도 다음 회차까지 기다리지 않도록 한 번 먼저 확인합니다.
  setTimeout(checkGoogleBudgetForAllAccounts, 30_000);
  setInterval(() => {
    const key = new Date().toISOString().slice(0, 16);
    if (!GOOGLE_BUDGET_MINUTES.includes(Number(key.slice(14))) || lastGoogleBudgetCheckKey === key) return;
    lastGoogleBudgetCheckKey = key;
    checkGoogleBudgetForAllAccounts();
  }, 60_000);
  console.log(`[구글 잔여예산] 확인 시작 - 매시 ${GOOGLE_BUDGET_MINUTES.join('·')}분에 읽어옵니다.`);
}

/** 매일 09:00, 18:00(한국 시간)에 자동 동기화를 실행합니다.
 * (2026-12-08) 하루 5회(7·9·14·17·19시)에서 2회로 줄였습니다. DB(Neon) 사용량과 전송량을 줄이기 위해서입니다. */
const AUTO_SYNC_HOURS_KST = [9, 18];
let lastAutoSyncKey = '';
function scheduleAutoSync() {
  setInterval(() => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: 'numeric', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (type) => parts.find(p => p.type === type)?.value;
    const hour = Number(get('hour')); const minute = Number(get('minute'));
    const dateKey = `${get('year')}-${get('month')}-${get('day')}-${hour}`;
    // 같은 시각(예: 07시)에 여러 번 실행되지 않도록, 그 시각의 첫 1분(0분)에만 실행하고 키로 중복을 막습니다.
    if (minute === 0 && AUTO_SYNC_HOURS_KST.includes(hour) && lastAutoSyncKey !== dateKey) {
      lastAutoSyncKey = dateKey;
      console.log(`[자동 동기화] 예약 시각 도달: 한국시간 ${hour}시`);
      runScheduledSyncForAllAccounts().catch(error => console.error('[자동 동기화] 처리되지 않은 오류:', error?.message || error));
    }
  }, 60_000);
  console.log(`[자동 동기화] 스케줄러 시작 - 매일 한국시간 ${AUTO_SYNC_HOURS_KST.join(', ')}시에 자동 실행됩니다.`);
}
/**
 * 30분마다(한국시간 8시~23시대, 매시 20분·50분) 모든 광고주의 "오늘 하루 · 계정+캠페인" 성과만 받아옵니다(2026-12-17).
 * 홈·캠페인 관리의 오늘 숫자가 18시 값에 멈춰 있지 않게 하려는 것입니다. 캠페인 관리 "동기화" 버튼과 같은 코드
 * (/api/campaigns/sync-today)를 그대로 부르고, 3일치 전체 동기화나 대형 수집이 돌고 있으면 이번 회차는 건너뜁니다.
 * 계정 15개 기준 한 번에 매체 API 약 30번, 20초 안팎입니다.
 */
let lastTodaySyncKey = '';
function scheduleTodaySync() {
  setInterval(() => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: 'numeric', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (type) => parts.find(p => p.type === type)?.value;
    const hour = Number(get('hour')) % 24; const minute = Number(get('minute'));
    const key = `${get('year')}-${get('month')}-${get('day')}-${hour}-${minute}`;
    if (!isTodaySyncSlot(hour, minute) || lastTodaySyncKey === key) return;
    lastTodaySyncKey = key;
    if (scheduledFullSyncRunning || activeBackgroundSyncs.size > 0 || scheduledTodaySyncRunning) {
      console.log('[오늘 자동 갱신] 전체 동기화·대형 수집이 진행 중이라 이번 회차는 건너뜁니다.');
      return;
    }
    scheduledTodaySyncRunning = true;
    withTimeout(callApiInternally('POST', '/api/campaigns/sync-today', { source: 'scheduled' }), 600_000, '[오늘 자동 갱신]')
      .then(result => {
        if (result.status !== 200) console.error('[오늘 자동 갱신] 실패:', result.body?.error || `HTTP ${result.status}`);
        else if (result.body?.failed?.length) console.error('[오늘 자동 갱신] 일부 계정 실패:', result.body.failed.map(f => `${f.label}: ${f.error}`).join(' / '));
      })
      .catch(error => console.error('[오늘 자동 갱신] 처리되지 않은 오류:', error?.message || error))
      .finally(() => { scheduledTodaySyncRunning = false; });
  }, 60_000);
  console.log(`[오늘 자동 갱신] 스케줄러 시작 - 한국시간 8~23시, 매시 ${TODAY_SYNC_MINUTES.join('·')}분에 오늘 성과만 받아옵니다.`);
}
if (pgPool) scheduleAutoSync();
if (pgPool) scheduleTodaySync();
if (pgPool) scheduleAutomationRules();
if (pgPool) scheduleNaverBizmoneyCheck();
if (pgPool) scheduleGoogleBudgetCheck();
if (pgPool) scheduleMetaLeadSheetSync();
if (pgPool) scheduleClickGuard();
if (pgPool) scheduleBacklinkWorker();

http.createServer(async (req,res)=>{
  let pathname;
  try {
    pathname = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    // 브라우저 확장 프로그램이나 외부에서 잘못 인코딩된 URL(예: %E0%A4%A)을 보내면
    // decodeURIComponent가 예외를 던집니다. 이 예외가 콜백 밖으로 나가면 Node.js가
    // 처리되지 않은 예외로 보고 서버 프로세스 전체를 종료시킵니다. 여기서 잡아서
    // 400 응답만 주고 서버는 계속 살아있게 합니다.
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('잘못된 요청 주소입니다.');
    return;
  }
  if (await handleConnector(req, res, pathname)) return;
  if (pathname.startsWith('/api/')) return handleApi(req, res, pathname);
  let file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(root)) { res.writeHead(403, SECURITY_HEADERS); return res.end('Forbidden'); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root,'index.html');
  fs.readFile(file,(err,buf)=>{
    if(err){
      const message = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>HOWTOM 유니버스 실행 오류</title><body style="font-family:system-ui;padding:40px;line-height:1.7"><h1>HOWTOM 유니버스 화면 파일을 찾지 못했습니다.</h1><p><code>dist/index.html</code>이 없거나 손상됐습니다.</p><p>ZIP을 완전히 압축 해제한 뒤 다시 실행하거나, 인터넷 연결 후 <code>npm run setup</code>을 실행해주세요.</p></body></html>`;
      res.writeHead(503,{...SECURITY_HEADERS,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      return res.end(message);
    }
    res.writeHead(200,{...SECURITY_HEADERS,'Content-Type':types[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-store, no-cache, must-revalidate, max-age=0', 'Pragma':'no-cache', 'Expires':'0'});
    res.end(buf);
  });
}).listen(port,'0.0.0.0',()=>{
  console.log(`HOWTOM 유니버스: http://localhost:${port}`);
  if (isPublicRuntime) console.log('[보안] 공개 실행 환경: /api 데이터 엔드포인트는 로그인 토큰을 요구합니다.');
});
