# CMComp · 코믹마켓 쇼핑 도우미

[简体中文](README.zh-CN.md) · [English](README.md) · [日本語](README.ja.md) · [繁體中文](README.zh-Hant.md) · **한국어**

부스 정리, 메뉴판 수집, 팀 구매 공유, 오프라인 지도와 목록 내보내기를 한곳에서 처리합니다.

[웹 열기](https://lpp12138.github.io/CMComp/) · [앱 받기](https://github.com/lpp12138/CMComp/releases/latest) · [가이드](docs/wiki/ko/Home.md) · [MCP 연결 가이드](docs/wiki/ko/MCP.md)

**처음 혼자 쓰기** 로그인이나 AI, Circle.ms 연동이 필요 없습니다. **첫 부스 추가**를 눌러 **星屑工房**과 **C109 · Day 1 · 東1 · ケ54a**를 입력한 뒤 **저장 후 상품 추가**를 선택하세요. 신간 2권(각 ¥500)과 배지 1개(¥300)를 적으면 합계 ¥1,300이 바로 표시됩니다. 자세한 내용은 [시작하기](docs/wiki/ko/Getting-Started.md)를 참고하세요.

**초대 링크로 참여하기** 팀장이 보낸 초대 링크를 열고 고유한 **팀 내 닉네임**을 입력한 뒤 같은 날짜로 전환하면 공유 목록이 바로 보입니다. 로그인이나 AI 설정은 필요 없습니다. 자세한 내용은 [팀 기능](docs/wiki/ko/Team.md)을 참고하세요.

## 메뉴판 수집 및 연속 보기

- 메뉴판은 창작자가 올린 상품 가격 이미지로, 카탈로그 서클 컷과는 다릅니다.
- **메뉴판**에서 **SNS에서 메뉴판 찾기**를 열어 로그인된 X와 Bluesky 게시물을 검색하고, **미리보기만**으로 원본 게시물을 확인한 뒤 저장하세요.
- **연속 보기**에서 방향키와 M 키로 읽음 표시를 남기며 빠르게 훑어볼 수 있습니다. 자세한 내용은 [카탈로그와 메뉴판](docs/wiki/ko/Catalog.md)을 참고하세요.

<img src="docs/images/ko/menus.png" width="520" alt="SNS에서 부스 메뉴판을 찾아 미리 보고 연속으로 넘기는 화면">

## 선택형 AI 메뉴판 도우미

**설정 → 모델** · API 주소 / API Key / 모델 이름

- 星屑工房의 신간 가격을 묻는 등 자연어로 질문하면 도구가 로컬 목록과 공개 페이지를 확인합니다.
- 메뉴판 원본 이미지를 보내거나 데이터를 바꾸기 전에 항상 먼저 묻습니다. API 키는 절대 노출하지 마세요. **모델 연결 테스트**로 연결을 확인하며, 전체 로컬 MCP는 기본 읽기 전용입니다. 자세한 내용은 [메뉴판 도우미](docs/wiki/ko/Assistant.md)와 [에이전트 안내](docs/agent.md)를 참고하세요.

<img src="docs/images/ko/model.png" width="600" alt="모델 API 설정과 모델 연결 테스트 화면">

## 팀 분담과 현장 구매

- 팀장은 [Apps Script 가이드](docs/wiki/ko/Apps-Script.md)를 따라 팀 시트를 만들고 링크를 나눌 수 있습니다.
- **저장 후 팀에 공유**를 선택하면 배지를 포함해 해당 부스의 모든 구매 요청이 함께 동기화됩니다.
- 현장에서 대기열 상태나 부분 구매도 기록할 수 있어 신간 2권만 사고 배지는 품절된 상황도 쉽게 관리합니다. 자세한 내용은 [현장 구매](docs/wiki/ko/Shopping.md)를 참고하세요.

<img src="docs/images/ko/team.png" width="460" alt="공유 부스의 구매 요청과 현장 대기 및 구매 진행 화면">

## 지도 인쇄와 오프라인 준비

**부스 지도 → 지도 인쇄** · **구매 목록 → 필터링한 목록을 CSV로 내보내기**

- 설치형 앱에서 [Circle.ms에 연결](docs/wiki/ko/Catalog.md)한 뒤 **설정 → 캐시 → 서클 정보 미리 저장**에서 C109 서클 정보를 기기에 미리 저장하세요.
- 지도의 인쇄 화면에서 인쇄용 PDF, PNG 이미지, 오프라인에서 표시를 클릭할 수 있는 **대화형 HTML**, 필터링된 CSV를 내보낼 수 있습니다.
- 웹 버전은 열 때 네트워크가 필요하므로 행사 전에 오프라인 파일을 미리 내보내고 다른 기기에도 백업을 보관하세요. 자세한 내용은 [오프라인과 백업](docs/wiki/ko/Offline.md)을 참고하세요.

<img src="docs/images/ko/export.png" width="900" alt="지도 인쇄 레이아웃과 PDF, PNG, 대화형 HTML 내보내기 화면">

---

문제가 생기면 [문제 해결](docs/wiki/ko/Troubleshooting.md)이나 [개발 안내](docs/maintenance.md)를 확인하세요. 이 프로젝트는 비공식 도구이며 [MIT 라이선스](LICENSE)로 공개됩니다. 행사장 지도와 기업 정보 등 제3자 권리는 [행사장 측](docs/venue.md)과 [각 권리자](docs/corporate.md)에 있습니다.
