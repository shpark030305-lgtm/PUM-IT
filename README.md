# 품앗이 PUM-IT | 경주 상인 공유마켓

**2026 소셜임팩트리그**

팀 프로젝트 부문 현대해상 소셜프론티어상 수상(2026.11.28)

<img width="529" height="491" alt="image" src="https://github.com/user-attachments/assets/235aae9e-1acb-4cf9-8007-107ce57a79fb" />


[일삼꾼의 품앗이 기획](https://github.com/shpark030305-lgtm/PUM-IT)을 기반으로 만든 다중 사용자 웹 MVP입니다. 상인이 빈 주방이나 객실을 등록하면 다른 상인이 이용을 신청하고 제공자가 승인합니다. 이용 완료 후 거래액의 2%를 지역 회복기금으로 모의 집계합니다.

<img width="3920" height="3720" alt="image" src="https://github.com/user-attachments/assets/4f6f9f5a-9f72-45f1-b1d3-9c1febc44974" />



<p align="center">
<img src="screens/home.png" width="30%" alt="공유마켓 홈">
<img src="screens/seller.png" width="30%" alt="제공자 승인">
<img src="screens/fund.png" width="30%" alt="회복기금">
</p>

## 시스템 아키텍처

```mermaid
flowchart TB
  A["자원 제공자 · 모바일 웹"] -->|HTTPS| C
  B["이용 신청자 · 모바일 웹"] -->|HTTPS| C
  C["Caddy · TLS / Reverse Proxy"] --> F
  subgraph WEB["FastAPI · Uvicorn"]
    F["정적 웹 UI + REST API"]
    F --> U["상인 계정 · Argon2 / 세션"]
    F --> R["자원 약정 · 공개 관리"]
    F --> T["예약 신청 · 승인 · 완료"]
    F --> G["기금 집계 · 공동구매 참여"]
    U & R & T & G --> S["SQLAlchemy · 트랜잭션"]
  end
  S --> D[("PostgreSQL 16")]
  D --- V["Docker Volume · pgdata"]
  classDef client fill:#eaf2ff,stroke:#2563eb,color:#143673
  classDef api fill:#205bd6,stroke:#174bb4,color:#fff
  classDef db fill:#d8f7ed,stroke:#059669,color:#065f46
  class A,B,C client
  class F,S api
  class D,V db
```

공개 배포 구성도입니다. 브라우저는 같은 출처의 API를 호출하며 8초마다 변경 사항을 확인합니다. 쿠키에는 세션 키만 보관하고 계정과 거래는 서버에 저장합니다.

## 거래 처리

```mermaid
sequenceDiagram
  actor S as 제공자
  participant API as FastAPI
  participant DB as Database
  actor B as 신청자
  S->>API: 약정 등록 후 안전 상태 직접 확인
  API->>DB: 비공개 → 공개
  B->>API: 자원 ID와 버전으로 신청
  API->>DB: 공개 상태와 버전 검사 후 선점
  alt 선점 성공
    API->>DB: 서버 가격으로 예약 생성
    S->>API: 신청 승인
    B->>API: 이용 완료
    API->>DB: 완료 처리와 모의 기금 기록, 자원 비공개
  else 이미 변경된 자원
    API-->>B: 409 Conflict
  end
```

한 자원은 한 번에 한 팀만 이용합니다. 거절 또는 취소하면 다시 공개됩니다. 이용 완료와 약정 수정 후에는 제공자가 안전 상태를 재확인해야 합니다. 기금은 완료된 거래별 적립액의 합계입니다.

## 공개 배포

Docker Compose가 설치된 서버와 도메인이 필요합니다. GitHub에는 이 폴더의 내용 전체를 저장소 최상위에 올립니다. GitHub Pages만으로는 Python 서버를 실행할 수 없습니다.

1. 서버에 저장소를 복제하고 도메인의 DNS를 서버로 연결합니다. 80, 443 포트로 접속할 수 있도록 설정합니다.
2. 서버에서 `.env.example`을 `.env`로 복사합니다. DB_PASSWORD에는 `python -c "import secrets; print(secrets.token_hex(32))"`로 만든 값을, DOMAIN에는 실제 호스트명만 입력합니다. COOKIE_SECURE=1을 유지합니다. .env는 커밋하지 않습니다.
3. 저장소 루트에서 아래 명령을 실행합니다.

```sh
docker compose --profile public up -d --build
docker compose ps
docker compose logs --tail=50 web proxy
```

HTTPS 주소의 /healthz에서 DB 연결을 확인합니다. /docs에서 API 명세를 볼 수 있습니다. 변경 요청은 X-Pum 헤더 값 1이 필요합니다. DB는 pgdata 볼륨에 보관됩니다. DB 백업과 복구 계획은 별도로 준비하세요.

## 개발 실행 (Windows PowerShell · Python 3.13)

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
$env:COOKIE_SECURE="0"
.\.venv\Scripts\python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

http://127.0.0.1:8000 에 접속합니다. DATABASE_URL이 없으면 개발용 SQLite 파일 pum.db를 생성합니다. HTTP용 쿠키 설정은 로컬 개발에만 사용하세요.

## 두 계정으로 확인하기

1. 일반 창에서 제공자 가입 → 자원등록 → 12,000원 주방 약정 → 등록한 자원 선택 → 안전 상태 확인 및 공개
2. 시크릿 창에서 다른 아이디로 가입 → 공유마켓 → 주방 이용 신청
3. 일반 창의 내 정보 → 새로고침 → 신청 승인
4. 시크릿 창의 내 정보 → 새로고침 → 모의 결제 및 이용 완료 → 회복현황에서 240원 증가 확인

## 테스트와 서비스 범위

`python -m pip install pytest httpx` 후 `python -m pytest -q`로 임시 SQLite 통합 테스트를 실행합니다. GitHub Actions는 PostgreSQL을 사용합니다. TEST_DATABASE_URL은 테스트 데이터를 생성하므로 테스트 전용 DB만 지정하세요.

- 가입, 로그인, 로그아웃, 소유권 확인, 동시 신청, 승인 권한, 취소, 거절 및 이중 적립 방지를 검사합니다.
- 결제와 기금은 모의 처리입니다. 안전 상태는 제공자 자기 확인이며 재난 정보나 공공 인증과 연동되지 않습니다. 공동구매는 참여 의향만 기록합니다.
- 공개 시범 운영 전 가입 및 로그인 요청 제한, 상인 인증, 계정 복구, 개인정보 처리 절차, 백업과 모니터링을 준비하세요. 최초 실행 시 테이블을 생성하며 스키마 변경용 마이그레이션은 포함하지 않습니다.
- 아이콘은 Lucide를 사용합니다. 라이선스는 static/LUCIDE-LICENSE.txt에 있습니다.

