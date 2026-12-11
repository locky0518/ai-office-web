/* 비밀값 금지: 아래 두 값은 placeholder 입니다. 배포 전에 실제 값으로 바꾸세요. */
window.MUSE_CONFIG = {
  // Google Identity Services 웹 클라이언트 ID (예: 1234-abc.apps.googleusercontent.com)
  GOOGLE_CLIENT_ID: "441285107803-oca2bcl5p0tqetre74cfak47otaeu1jm.apps.googleusercontent.com",
  // Render 중계 서버 주소 (끝에 / 없이)
  RELAY_BASE_URL: "https://ai-office-relay-r2as.onrender.com",

  // 폴링 주기
  POLL_DIRECTIVE_MS: 25000, // 비서실 지시: 답변 확인
  POLL_FEED_MS: 28000, // 에이전트 채팅방: 피드 동기화

  // 자동 회의 기본값
  DEFAULT_TURNS: 4,
  TURN_OPTIONS: [4, 6, 8],
};
