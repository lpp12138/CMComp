# MCP 연결 가이드

MCP를 연결하면 외부 도우미에서 현재 작업 공간의 즐겨찾기, 메뉴판, 구매 진행 상황을 확인할 수 있습니다. 내장 메뉴판 도우미만 사용한다면 이 설정은 건너뛰어도 됩니다.

## 1. 즐겨찾기가 있는 창 연결하기

로컬 전체 버전을 사용하세요. 소스에서 실행하려면 Node.js 24 이상을 설치하고 CMComp를 시작한 뒤 `http://127.0.0.1:4317`을 여세요. 같은 컴퓨터에서 클라이언트가 로컬 스크립트를 실행하고 표준 입출력(stdio)으로 통신할 수 있어야 합니다. 공개 웹 버전이나 원격 URL만 지원하는 클라이언트에서는 이 방식으로 연결할 수 없습니다.

1. 브라우저와 Mac 앱은 즐겨찾기를 따로 저장합니다. 목록이 있는 창에서 작업 공간을 선택한 다음 **설정 → 서비스 연결 → MCP 도구 연결** 메뉴를 여세요.
2. **이 기기에서 MCP 연결 사용** 항목을 켜고 쓰기 권한은 꺼 두세요. 개인 컴퓨터에서 다음에도 같은 설정을 사용하려면 **이 기기에 MCP 연결 키 저장** 항목을 선택하세요. **설정 저장** 버튼을 누르세요.
3. **MCP 연결됨** 표시가 나타나면 **로컬 MCP 테스트** 버튼을 눌러 행사 회차, 작업 공간, 권한을 확인하세요. 사용하는 동안 창을 열어 두세요. 작업 공간을 전환하면 이후 조회 범위도 달라집니다.

## 2. 클라이언트 설정하기

| 클라이언트 | CMComp 버튼 | 붙여넣을 위치 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp) | Codex 설정 복사 | `~/.codex/config.toml`에서 `[mcp_servers.cmcomp]`와 해당 `env` 섹션을 추가하거나 수정하세요. |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | Gemini CLI 설정 복사 | `~/.gemini/settings.json`에 병합하세요. 재시작 후 `/mcp`로 도구 목록을 확인하세요. |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | JSON 복사 | Settings → Developer → Edit Config에서 `claude_desktop_config.json`을 편집하세요. |
| Cursor | JSON 복사 | 개인 설정 파일 `~/.cursor/mcp.json`에 병합하세요. |

이미 `mcpServers`가 있다면 그 안의 `cmcomp` 항목만 추가하거나 교체하세요. 저장 후 클라이언트를 재시작하면 스크립트가 자동으로 실행됩니다. 설정에 연결 키가 포함되므로 채팅에 붙여 넣거나 저장소에 올리지 마세요. MCP 연결 자체에는 모델 API 키가 필요하지 않습니다.

## 3. 클라이언트에서 연결 확인하기

로컬 테스트는 로컬 서비스만 확인합니다. 외부 도우미에 아래 요청을 하나씩 보내세요. 먼저 작업 공간을 확인하고 다음 응답을 실제 목록과 비교하세요.

> CMComp의 `get_context`를 호출해서 현재 작업 공간, 행사 회차, 날짜, 쓰기 권한을 알려 줘.

> 로컬 데이터만 사용해 줘. `list_saved_menus`로 2일 차 즐겨찾기 부스 중 메뉴판이 저장된 곳을 최대 5개까지 보여 줘. 조건에 맞는 부스가 없으면 빈 목록을 반환해 줘.

조회와 추천은 읽기 전용으로도 가능합니다. 목록을 수정하려면 **MCP가 현재 목록을 수정하도록 허용** 항목을 선택하고 저장하세요. 병합된 지도는 항상 읽기 전용입니다. 외부 도우미는 도구가 반환한 메모 등을 볼 수 있으며, 온라인 검색에는 비용이 발생할 수 있습니다.

## 4. 문제 해결

- **복사 버튼이 보이지 않음** — 설정을 저장하고 연결될 때까지 기다리세요. 한 키로 한 번에 한 창만 연결할 수 있습니다. 이전 창을 닫거나 별도 키를 생성하세요.
- **로컬 테스트는 통과했지만 조회에 실패함** — 클라이언트 설정을 다시 불러오세요. `CMCOMP_URL`이 로컬 웹 서비스 주소인지 확인하세요. 기본 포트는 4317이고 4318은 팀 API 전용입니다.
- **창을 다시 열면 연결이 끊김** — 임시 키는 현재 탭 세션에서만 유효합니다. 키를 바꾸거나 앱을 옮겼다면 설정을 다시 복사한 뒤 클라이언트를 재시작하세요.
- **Node를 찾을 수 없음** — `command`에 Node 실행 파일의 절대 경로를 입력하고 `args`의 스크립트 경로를 확인하세요.

## 설정 예시

가급적 CMComp에서 생성한 설정을 사용하세요. 직접 입력하려면 아래 예시에서 스크립트 절대 경로, 서비스 주소, 연결 키를 바꾸세요. 순서대로 Codex용 TOML과 범용 JSON입니다. Gemini CLI용 설정은 `cmcomp` 안에 `"timeout": 320000`을 추가합니다. 단위는 밀리초로, Codex의 320초와 같습니다.

```toml
[mcp_servers.cmcomp]
command = "node"
args = ["/absolute/path/CMComp/agent/mcp.mjs"]
tool_timeout_sec = 320

[mcp_servers.cmcomp.env]
CMCOMP_URL = "http://127.0.0.1:4317"
CMCOMP_BRIDGE_KEY = "YOUR_CMCOMP_BRIDGE_KEY"
```

```json
{
  "mcpServers": {
    "cmcomp": {
      "command": "node",
      "args": ["/absolute/path/CMComp/agent/mcp.mjs"],
      "env": {
        "CMCOMP_URL": "http://127.0.0.1:4317",
        "CMCOMP_BRIDGE_KEY": "YOUR_CMCOMP_BRIDGE_KEY"
      }
    }
  }
}
```

[CMComp 사용 가이드](Home.md) · [메뉴판 도우미](Assistant.md)
