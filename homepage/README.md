# HOWTOM 회사 홈페이지 (howtom.co.kr)

Universe 저장소 안의 `homepage/` 폴더에 들어 있는 별도 서비스입니다.
Railway에서 Universe, Studio와 같은 프로젝트 안에 서비스 하나로 올립니다.

## 폴더 구성

```
homepage/
  package.json      시작 명령 (node server.mjs)
  server.mjs        정적 파일 + 상담 신청 접수(/api/inquiry)
  public/
    index.html      홈페이지 전체 (디자인, 문구, 스타일)
    favicon.png     브라우저 탭 아이콘
```

문구를 바꿀 때는 `public/index.html`만 고치면 됩니다.

## Railway 처음 설정 (한 번만)

1. Railway에서 Universe가 있는 프로젝트를 엽니다.
2. **+ New → GitHub Repo** 에서 Universe와 같은 저장소를 고릅니다.
3. 새로 생긴 서비스의 **Settings**에서
   - **Root Directory**: `/homepage`
   - **Watch Paths**: `/homepage/**` (홈페이지 파일이 바뀔 때만 다시 배포)
   - 서비스 이름은 `homepage` 정도로 바꿔 두면 구분하기 좋습니다.
4. **Variables**에 아래 값을 넣습니다. (둘 다 선택)
   - `DATABASE_URL`: Universe와 같은 값을 넣으면 상담 신청이 `homepage_inquiries` 테이블에 저장됩니다. 첫 신청이 들어올 때 테이블이 자동으로 만들어집니다.
   - `INQUIRY_WEBHOOK_URL`: 슬랙이나 디스코드 웹훅 주소를 넣으면 신청이 올 때마다 알림이 갑니다.
   - 둘 다 비워 두면 신청 내용은 Railway의 Deploy Logs에만 `[inquiry]`로 남습니다.
5. **Settings → Networking → Custom Domain** 에 `howtom.co.kr` (그리고 `www.howtom.co.kr`)을 추가하고, Railway가 알려주는 DNS 값을 도메인 업체(가비아 등)에 등록합니다.
   기존 홈페이지 호스팅은 새 홈페이지가 잘 뜨는 걸 확인한 뒤에 해지하세요.

Universe 서비스도 같은 저장소를 보고 있으니, Universe 서비스의 **Watch Paths**에 `/**`와 `!/homepage/**` 두 줄을 넣어 두면 홈페이지만 고쳤을 때 Universe가 다시 배포되지 않습니다.

## 배포

평소처럼 커밋하고 푸시하면 됩니다.

```
git add homepage
git commit -m "홈페이지 개편"
git push
```

## 내 컴퓨터에서 미리 보기

```
cd homepage
node server.mjs
```

브라우저에서 http://localhost:3000 을 엽니다. (DATABASE_URL 없이 실행하면 상담 신청은 터미널에만 찍힙니다.)

## Studio 예시 카드에 이미지 넣기

`public/images/` 폴더를 만들어 이미지를 넣고, `index.html`에서 `.ref-img` 6개 중 바꿀 칸을 아래처럼 고칩니다.

```html
<div class="ref-img"><img src="/images/studio-1.jpg" alt="후기형 숏폼 광고 예시"></div>
```
