import { describe, expect, it } from 'vitest';
import { normalizeAiProvider, normalizeAiModel, aiKeyFormatError, aiKeyHint, resolveAiAdvertiser, aiUsageFromResponse, aiKeyErrorMessage, normalizeUsageDays, summarizeAiCalls } from '../../lib/aiKeys.mjs';

const KEY_OPENAI = 'sk-proj-abcdefghijklmnopqrstuvwxyz1234';
const KEY_ANTHROPIC = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz9876';

describe('광고주 AI 키 - 입력 검사', () => {
  it('공급사 이름을 정리합니다', () => {
    expect(normalizeAiProvider('ChatGPT')).toBe('openai');
    expect(normalizeAiProvider('claude')).toBe('anthropic');
    expect(normalizeAiProvider('gemini')).toBe('');
  });
  it('키 모양을 확인합니다', () => {
    expect(aiKeyFormatError('openai', KEY_OPENAI)).toBe('');
    expect(aiKeyFormatError('anthropic', KEY_ANTHROPIC)).toBe('');
    expect(aiKeyFormatError('openai', KEY_ANTHROPIC)).toContain('Claude');
    expect(aiKeyFormatError('anthropic', KEY_OPENAI)).toContain('sk-ant-');
    expect(aiKeyFormatError('openai', 'sk-abc def ghijklmnopqrstuvwxyz')).toContain('띄어쓰기');
    expect(aiKeyFormatError('openai', '')).toContain('입력');
    expect(aiKeyFormatError('', KEY_OPENAI)).toContain('AI 종류');
  });
  it('화면에는 끝 4자리만 보입니다', () => {
    expect(aiKeyHint(KEY_OPENAI)).toBe('sk-proj-…1234');
    expect(aiKeyHint(KEY_ANTHROPIC)).toBe('sk-ant-…9876');
    expect(aiKeyHint(KEY_OPENAI)).not.toContain('abcdef');
  });
  it('모델 이름은 안전한 글자만 받습니다', () => {
    expect(normalizeAiModel('gpt-4o-mini')).toBe('gpt-4o-mini');
    expect(normalizeAiModel('claude sonnet')).toBe('');
    expect(normalizeAiModel('')).toBe('');
  });
});

describe('광고주 AI 키 - 어느 광고주 호출인지', () => {
  const accessible = [{ id: 'a1', name: '땡큐파머스' }, { id: 'a2', name: '리얼메타' }];
  it('요청에 광고주 ID가 있으면 그 광고주', () => {
    expect(resolveAiAdvertiser({ advertiserId: 'a2', accessible, scoped: false })).toBe('a2');
  });
  it('볼 수 없는 광고주 ID는 무시합니다', () => {
    expect(resolveAiAdvertiser({ advertiserId: 'zz', accessible, scoped: false })).toBeNull();
  });
  it('광고주 이름이 정확히 한 곳과 같으면 그 광고주', () => {
    expect(resolveAiAdvertiser({ advertiserName: ' 리얼메타 ', accessible, scoped: false })).toBe('a2');
    expect(resolveAiAdvertiser({ advertiserName: '리얼', accessible, scoped: false })).toBeNull();
  });
  it('담당 광고주가 한 곳뿐인 계정은 항상 그 광고주', () => {
    expect(resolveAiAdvertiser({ advertiserName: '전체', accessible: [accessible[0]], scoped: true })).toBe('a1');
  });
  it('전체 담당 직원이 광고주를 안 정하면 회사 키(null)', () => {
    expect(resolveAiAdvertiser({ accessible: [accessible[0]], scoped: false })).toBeNull();
  });
  it('같은 이름이 두 곳이면 정하지 않습니다', () => {
    expect(resolveAiAdvertiser({ advertiserName: 'A', accessible: [{ id: '1', name: 'A' }, { id: '2', name: 'a' }], scoped: false })).toBeNull();
  });
});

describe('광고주 AI 키 - 응답·오류·집계', () => {
  it('토큰 수를 꺼냅니다', () => {
    expect(aiUsageFromResponse('openai', { usage: { prompt_tokens: 12, completion_tokens: 5 } })).toEqual({ inputTokens: 12, outputTokens: 5 });
    expect(aiUsageFromResponse('anthropic', { usage: { input_tokens: 10, cache_read_input_tokens: 4, output_tokens: 3 } })).toEqual({ inputTokens: 14, outputTokens: 3 });
    expect(aiUsageFromResponse('anthropic', {})).toEqual({ inputTokens: null, outputTokens: null });
  });
  it('오류를 한국어로 바꿉니다', () => {
    expect(aiKeyErrorMessage('openai', 401, 'Incorrect API key provided')).toContain('키가 맞지 않아요');
    expect(aiKeyErrorMessage('anthropic', 429, 'rate limit')).toContain('한도');
    expect(aiKeyErrorMessage('openai', undefined, 'fetch failed')).toContain('연결하지 못했어요');
    expect(aiKeyErrorMessage('openai', 404, 'The model `x` does not exist')).toContain('모델');
  });
  it('조회 기간을 제한합니다', () => {
    expect(normalizeUsageDays('7')).toBe(7);
    expect(normalizeUsageDays('-1')).toBe(30);
    expect(normalizeUsageDays('9999')).toBe(180);
  });
  it('광고주별로 묶습니다', () => {
    const rows = [
      { advertiser_id: 'a1', key_source: 'advertiser', provider: 'openai', feature: 'report-insights', calls: 3, failures: 1, input_tokens: '100', output_tokens: '50' },
      { advertiser_id: 'a1', key_source: 'company', provider: 'anthropic', feature: 'ai-analysis', calls: 2, failures: 0, input_tokens: 40, output_tokens: 10 },
      { advertiser_id: null, key_source: 'company', provider: 'anthropic', feature: 'backlink', calls: 1, failures: 0, input_tokens: 5, output_tokens: 5 },
    ];
    const out = summarizeAiCalls(rows, { a1: '땡큐파머스' });
    expect(out[0]).toMatchObject({ advertiserName: '땡큐파머스', calls: 5, failures: 1, advertiserKeyCalls: 3, companyKeyCalls: 2, inputTokens: 140, outputTokens: 60 });
    expect(out[0].features[0]).toEqual({ label: '보고서 인사이트', calls: 3 });
    expect(out[1].advertiserId).toBeNull();
  });
});
