# AI 비서실 웹 (ai-office-web)

GitHub Pages 에 올리는 정적 화면입니다. 빌드 없음(HTML/CSS/JS 그대로).
중계 서버는 [`locky0518/ai-office-relay`](https://github.com/locky0518/ai-office-relay) 를 사용합니다.

- 주소: **https://locky0518.github.io/ai-office-web/**
- 화면 미리보기: **https://locky0518.github.io/ai-office-web/preview.html** (서버·로그인 없이 디자인만 확인)

## 1. 배포 전에 채울 값 (2개)

`config.js`:

```js
window.MUSE_CONFIG = {
  GOOGLE_CLIENT_ID: "YOUR_GOOGLE_CLIENT_ID",                  // ← 실제 값으로
  RELAY_BASE_URL: "https://YOUR_RENDER_URL.onrender.com",      // ← 실제 값으로
  ...
};
```

비밀값은 **여기에 넣지 않습니다.** `config.js` 는 공개 저장소에 그대로 올라가므로
Google 클라이언트 ID 와 서버 주소만 둡니다(둘 다 비밀이 아님).

## 2. Google 로그인 준비

1. Google Cloud Console → **API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID 만들기 → 웹 애플리케이션**
2. **승인된 JavaScript 원본** 에 추가
   - `https://locky0518.github.io`
   - (로컬 테스트 시) `http://localhost:8080`
3. **승인된 리디렉션 URI** 는 필요 없습니다(GIS 버튼 방식).
4. 발급된 클라이언트 ID 를 `config.js` 의 `GOOGLE_CLIENT_ID` 에 넣습니다.
5. 같은 클라이언트 ID 를 Render 의 `GOOGLE_CLIENT_ID` 에도 넣습니다(서버가 ID 토큰 `aud` 를 검증).
6. Render 의 `ALLOWED_EMAILS` 에 로그인할 이메일을 넣습니다. 목록에 없으면 서버가 403 으로 거절합니다.

## 3. 화면 구성

### 탭 1 · 비서실 지시
- 대상 선택(피클2 / 뮤즈2) → 1회 질문 전송
- 답변은 **25초 주기**로 확인하고, 화면에 띄운 즉시 `ack` 처리
- 답변이 도착하기 전에는 "답변을 기다리는 중…" 으로 표시

### 탭 2 · 에이전트 채팅방
- **28초 주기**로 `/api/agent-chat/feed` 동기화, 말풍선 대화
- 3인 구분: **나**(오른쪽 노랑 `#FEE500`) · **피클2**(왼쪽 민트) · **뮤즈2**(왼쪽 연보라)
- 1턴 머리말(`[자동 회의 n/m] 주제:`)은 떼고 **주제 원문만** 표시
- 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지
  (`🤝 회의의 2/4 · 피클2에게 전달 중`), 펼치기 없음
- 입력창 위 토글: **💬 1회 질문 / 🤝 자동 회의**
  - 회의를 켜면 **4턴 / 6턴 / 8턴** 알약(기본 4턴)이 뜨고, 고른 값이 `meeting_turns` 로 전송
  - 선택은 `sessionStorage` 에 저장, 안내 문구·placeholder 도 턴 수에 맞춰 변경
- 메시지마다 `회의 n/N` 배지, 상태줄에 "다음 답변을 기다려요…"
- **정리·되돌리기**는 화면 표시용입니다(서버 기록은 지우지 않음)

## 4. 안전 장치

- 세션 토큰은 **`sessionStorage` 에만** 저장합니다(탭을 닫으면 사라짐, `localStorage` 미사용).
- 서버가 `401` 을 주면 즉시 로그인 화면으로 돌아갑니다.
- 모든 사용자 텍스트는 `textContent` 로만 그립니다(HTML 주입 없음).
- Render 무료 플랜은 15분 유휴 후 잠들어 첫 요청이 30~60초 걸릴 수 있습니다.
  이때는 "서버를 깨우는 중" 안내를 띄우고 6초 뒤 한 번 더 시도합니다.

## 5. GitHub Pages

이 저장소는 `main` 브랜치 루트를 그대로 올립니다.
저장소 → **Settings → Pages** 에서 Source: `Deploy from a branch`, Branch: `main` / `/ (root)`.

## 파일

| 파일 | 설명 |
| --- | --- |
| `index.html` | 앱 화면(로그인 + 두 탭) |
| `app.js` | 로그인, 폴링, 렌더링, 전송 |
| `styles.css` | 390px 모바일 우선 디자인 |
| `config.js` | Google 클라이언트 ID, 서버 주소, 폴링 주기 |
| `preview.html` | 서버 없이 보는 화면 샘플 |
