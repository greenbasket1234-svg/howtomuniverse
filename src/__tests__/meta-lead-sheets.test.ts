import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  parseSpreadsheetId, normalizeSheetName, sheetColumnOptions, normalizeSheetColumns, sheetHeader, leadSheetRow, a1Range,
  syncWindow, newLeadsInOrder, serviceAccountFromEnv, serviceAccountJwt, sheetErrorMessage, DEFAULT_SHEET_NAME,
  isRetryableSheetStatus, isRepeatableSheetCall, SHEET_RETRY_DELAYS_MS,
} from '../../lib/metaLeadSheets.mjs';
import { sheetColumnOptions as clientOptions } from '../utils/metaLeadsApi';

const questions = [{ key: 'full_name', label: '이름', type: 'FULL_NAME' }, { key: 'phone_number', label: '연락처', type: 'PHONE' }];
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab';

describe('metaLeadSheets', () => {
  it('구글 일시 오류(429·5xx·연결 끊김)만 다시 보냄', () => {
    for (const st of [429, 500, 502, 503, 504, 0, undefined]) expect(isRetryableSheetStatus(st)).toBe(true);
    for (const st of [400, 401, 403, 404]) expect(isRetryableSheetStatus(st)).toBe(false);
    expect(SHEET_RETRY_DELAYS_MS.length).toBeGreaterThan(0);
  });
  it('다시 보내도 줄이 겹치지 않는 호출만 다시 보냄', () => {
    expect(isRepeatableSheetCall('GET', 'abc/values/x')).toBe(true);
    expect(isRepeatableSheetCall('PUT', "abc/values/'t'!A5:C5?valueInputOption=RAW")).toBe(true);
    expect(isRepeatableSheetCall('POST', 'abc/values:batchUpdate')).toBe(true);
    expect(isRepeatableSheetCall('POST', 'abc:batchUpdate')).toBe(false);
    expect(isRepeatableSheetCall('POST', 'abc/values/x:append?valueInputOption=RAW')).toBe(false);
  });
  it('시트 주소나 ID에서 ID만 꺼냄', () => {
    expect(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`)).toBe(ID);
    expect(parseSpreadsheetId(ID)).toBe(ID);
    expect(parseSpreadsheetId('https://example.com/x')).toBeNull();
    expect(parseSpreadsheetId('')).toBeNull();
  });
  it('탭 이름 정리', () => {
    expect(normalizeSheetName('  ')).toBe(DEFAULT_SHEET_NAME);
    expect(normalizeSheetName('리드/DB:1')).toBe('리드DB1');
  });
  it('서버와 화면의 열 목록이 같음', () => {
    expect(clientOptions(questions)).toEqual(sheetColumnOptions(questions));
  });
  it('양식에 없는 열은 빼고 중복은 한 번만', () => {
    expect(normalizeSheetColumns(['created', 'q:phone_number', 'q:nope', 'created', 'evil'], questions)).toEqual(['created', 'q:phone_number']);
  });
  it('제목 줄과 행', () => {
    const cols = ['created', 'q:full_name', 'q:phone_number', 'organic', 'platform'];
    expect(sheetHeader(cols, questions)).toEqual(['접수 시각', '이름', '연락처', '유입', '플랫폼']);
    const lead = { id: '9', createdTime: '2026-12-14T01:02:03+0000', answers: { full_name: '홍길동', phone_number: '+821012345678' }, isOrganic: false, platform: 'ig' };
    expect(leadSheetRow(lead, cols)).toEqual(['2026-12-14 10:02:03', '홍길동', '01012345678', '광고', '인스타그램']);
  });
  it('범위 표기에서 작은따옴표를 두 번 씀', () => {
    expect(a1Range("Kim's", 'A1')).toBe("'Kim''s'!A1");
  });
  it('읽을 기간: 처음엔 시작일부터, 다음엔 마지막 보낸 날 3일 전부터', () => {
    const now = Date.parse('2026-12-20T03:00:00Z');
    expect(syncWindow('2026-12-01', null, now)).toEqual({ from: '2026-12-01', to: '2026-12-20' });
    expect(syncWindow('2026-12-01', '2026-12-19T03:00:00Z', now)).toEqual({ from: '2026-12-16', to: '2026-12-20' });
    expect(syncWindow('2026-12-18', '2026-12-19T03:00:00Z', now)).toEqual({ from: '2026-12-18', to: '2026-12-20' });
  });
  it('보낸 리드는 빼고 오래된 것부터', () => {
    const leads = [{ id: '3', createdTime: '2026-12-03' }, { id: '1', createdTime: '2026-12-01' }, { id: '2', createdTime: '2026-12-02' }];
    expect(newLeadsInOrder(leads, new Set(['2'])).map(l => l.id)).toEqual(['1', '3']);
  });
  it('서비스 계정 읽기와 서명', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const sa = serviceAccountFromEnv({ GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'bot@p.iam.gserviceaccount.com', private_key: pem }) });
    expect(sa?.clientEmail).toBe('bot@p.iam.gserviceaccount.com');
    expect(serviceAccountFromEnv({})).toBeNull();
    expect(serviceAccountFromEnv({ GOOGLE_SERVICE_ACCOUNT_JSON: '{bad' })).toBeNull();
    const jwt = serviceAccountJwt(sa!, 1000);
    const [h, c, sig] = jwt.split('.');
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
    expect(claims).toMatchObject({ iss: 'bot@p.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/spreadsheets', exp: 4600 });
    expect(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
  });
  it('권한 오류는 공유하라고 안내', () => {
    expect(sheetErrorMessage(403, 'x', 'bot@p')).toContain('bot@p');
  });
});

import {
  suggestSheetMapping, detectMatchFormats, matchedSheetRow, formatPhoneAs, formatCreatedAs, createdKey, cellCreatedKey, nextEmptyRow,
  normalizeSheetMapping, trimHeader,
} from '../../lib/metaLeadSheets.mjs';

describe('이미 쓰는 시트에 맞춰 넣기', () => {
  const qs = [
    { key: '원하는_오토바이_모델은?', label: '원하는 오토바이 모델은?', type: 'CUSTOM' },
    { key: 'full_name', label: 'Full name', type: 'FULL_NAME' },
    { key: 'phone_number', label: 'Phone number', type: 'PHONE' },
    { key: 'city', label: 'City', type: 'CITY' },
  ];
  const header = ['날짜', '플랫폼', '원하는 오토바이 모델', '이름', '전화번호', '도시', '기타 참고사항', '상담 결과', '계약 현황'];
  it('제목 줄 이름으로 짝짓기, 사람이 쓰는 열은 비워 둠', () => {
    expect(suggestSheetMapping(header, qs)).toEqual(['created', 'platform', 'q:원하는_오토바이_모델은?', 'q:full_name', 'q:phone_number', 'q:city', null, null, null]);
  });
  it('시트 마지막 줄 값 모양을 따라감', () => {
    const rows = [header, ['2026-12-16 9:25:13', 'fb', '혼다 pcx125', '가', '821021181342', '합천', '', '기존고객']];
    expect(detectMatchFormats(rows, suggestSheetMapping(header, qs), qs)).toEqual({ created: 'h', platform: 'code', phone: 'local' });
  });
  it('한 줄 만들기: 짝 없는 열은 null, 끝 null은 뺌, 수식처럼 보이는 글자는 글자로', () => {
    const mapping = suggestSheetMapping(header, qs);
    const lead = { id: '1', createdTime: '2026-12-15T15:01:46+0000', platform: 'ig', answers: { '원하는_오토바이_모델은?': '혼다 pcx125', full_name: '=SUM(1)', phone_number: '+821071074315', city: '서울' } };
    expect(matchedSheetRow(lead, mapping, { created: 'h', platform: 'code', phone: 'digits' }, qs)).toEqual(['2026-12-16 0:01:46', 'ig', '혼다 pcx125', "'=SUM(1)", '821071074315', '서울']);
    const gap = [null, 'q:full_name', null, 'q:city', null];
    expect(matchedSheetRow(lead, gap, {}, qs)).toEqual([null, "'=SUM(1)", null, '서울']);
  });
  it('전화번호 모양', () => {
    expect(formatPhoneAs('+821071074315', 'digits')).toBe('821071074315');
    expect(formatPhoneAs('+821071074315', 'local-dash')).toBe('010-7107-4315');
    expect(formatPhoneAs('010-7107-4315', 'plus')).toBe('+821071074315');
    expect(formatPhoneAs('01071074315', 'local')).toBe('01071074315');
    expect(formatPhoneAs('+12025550100', 'digits')).toBe('+12025550100');
    expect(formatPhoneAs('821021181342', 'local')).toBe('01021181342');
  });
  it('0으로 시작하는 번호는 글자로 넣어 0이 사라지지 않게', () => {
    const lead = { id: '1', createdTime: '', answers: { phone_number: '+821071074315' } };
    expect(matchedSheetRow(lead, ['q:phone_number'], { phone: 'local' }, qs)).toEqual(["'01071074315"]);
  });
  it('날짜 비교와 다음 줄', () => {
    expect(formatCreatedAs('2026-12-15T15:01:46+0000', 'hh')).toBe('2026-12-16 00:01:46');
    expect(createdKey('2026-12-16 0:01:46')).toBe('2026-12-16 00:01:46');
    expect(cellCreatedKey(46372.00123842593)).toBe('2026-12-16 00:01:47');
    expect(nextEmptyRow([header, ['a'], [], ['', '', 'x']])).toBe(5);
    expect(nextEmptyRow([header])).toBe(2);
  });
  it('짝 정리: 없는 항목·중복은 비움, 열 개수는 제목 줄과 같게', () => {
    expect(normalizeSheetMapping(['created', 'created', 'evil'], ['a', 'b', 'c', 'd'], qs)).toEqual(['created', null, null, null]);
    expect(trimHeader(['a', ' b ', '', ''])).toEqual(['a', 'b']);
  });
});

describe('항목 골라 쌓기도 맨 아래에', () => {
  it('중간에 빈 줄이 있어도 마지막으로 채워진 줄 다음', () => {
    expect(nextEmptyRow([['날짜', '이름'], [], ['2025-07-11 15:06:21', '가'], ['2025-07-11 18:17:47', '나']])).toBe(5);
  });
  it('전화번호는 010 형태 글자로', () => {
    const qs = [{ key: 'phone', label: '전화번호', type: 'PHONE' }];
    expect(leadSheetRow({ id: '1', createdTime: '', answers: { phone: '+821087820000' } }, ['q:phone'], qs)).toEqual(['01087820000']);
  });
});
