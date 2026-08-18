<div align="center">

# 🎬 YAMP
### Yet Another Media Player

**쉽게 배포할 수 있는 Docker 기반 웹 영상 재생 플랫폼**

<br>

**한국어** | [English](README.en.md)

<br>

![Docker](https://img.shields.io/badge/Docker-required-2496ED?logo=docker&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-Express-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

<br>

[주요 기능](#-주요-기능) · [설치](#1-준비물) · [설정](#3-설정-docker-composeyml) · [문제 해결](#9-문제-해결)

</div>

<br>

---

## 주요 기능

<div align="center">

| 기능 | 설명 |
|:---:|:---|
| **홈 화면** | 라이브러리 전체에서 무작위 영상 썸네일 + 파일명 + 재생시간 표시<br>"10분 이상" 필터, "새로운 영상 보기"로 안 본 영상만 계속 불러오기 |
| **최근 추가된 영상** | 파일 추가 순으로 모아보기 |
| **검색** | 파일명 / 폴더 경로로 라이브러리 전체 검색 |
| **폴더 탐색** | 왼쪽 상단 ☰ 사이드바에서 폴더 구조를 펼쳐보며 이동<br>폴더 안에서 이름순 / 최신순 / 길이순 정렬 |
| **폴더 즐겨찾기** | 서버에 저장되어 로그인한 모든 기기에서 동일하게 보임 |
| ▶**시청 기록 + 이어보기** | 보던 영상을 다시 열면 멈췄던 지점부터 자동 재생<br>썸네일에 진행률 바 표시 |
| **백그라운드 캐싱** | 서버가 미리 라이브러리 전체의 썸네일/재생시간을 계산해둠<br>시간이 지날수록 로딩이 빨라짐 |
| **비밀번호 보호** | 선택 사항 — 켜고 끌 수 있음 |

</div>

---

## 1. 준비물

- Docker와 Docker Compose가 설치된 서버 (시놀로지 NAS라면 **Container Manager** 패키지)
- 영상이 들어있는 폴더

## 2. 설치

```bash
git clone https://github.com/YOUR_USERNAME/yamp.git
cd yamp
```

> 시놀로지라면 `File Station`으로 이 폴더 전체를 원하는 공유 폴더(예: `docker/yamp`) 아래 업로드해도 됩니다.

## 3. 설정 (`docker-compose.yml`)

```yaml
ports:
  - "6969:3000"        # http://서버주소:6969 로 접속
environment:
  - PASSWORD=            # 비밀번호로 보호하려면 값을 입력 (비워두면 로그인 없이 바로 접속)
volumes:
  - /volume1/video:/media:ro   # 실제 영상 폴더 경로
```

| 항목 | 설명 |
|---|---|
| `PASSWORD` | 값을 채우면 접속 시 비밀번호 입력 화면이 뜹니다. 비워두면(기본값) 인증 없이 누구나 바로 볼 수 있어요 — 집 안에서만 쓰거나 이미 다른 방식(VPN, 리버스 프록시 인증 등)으로 접근을 제한하고 있다면 꺼두는 게 더 편할 수 있습니다. |
| `volumes` 경로 | `/volume1/video` 부분을 실제 영상이 있는 경로로 바꿔주세요. |
| `ports` | 포트를 바꾸고 싶으면 왼쪽 숫자만 수정하세요. |

## 4. 실행

### 방법 A. Container Manager (시놀로지 GUI)

1. Container Manager 실행 → **프로젝트** 탭 → **생성**
2. 프로젝트 이름 입력, 경로는 위에서 업로드한 `yamp` 폴더 선택
3. `docker-compose.yml`을 자동으로 인식합니다 → **다음** → **완료**

### 방법 B. 터미널 / SSH

```bash
docker compose up -d --build
```

## 5. 접속

브라우저에서 `http://서버주소:6969` 으로 접속합니다. `PASSWORD`를 설정했다면 로그인 화면이 뜹니다.

> 첫 실행 시 라이브러리 전체를 스캔하는 데 폴더/파일 개수에 따라 시간이 걸릴 수 있습니다. 스캔이 끝나면 서버가 **백그라운드에서** 라이브러리 전체의 재생시간/썸네일을 미리 계산해 캐시에 저장합니다 (`data/` 폴더에 저장, 컨테이너를 재시작해도 유지됨). 이 작업이 진행되는 동안에는 홈 화면 하단 상태 표시줄에 `백그라운드 캐싱 중 120/500`처럼 진행률이 표시되고, 끝날수록 로딩이 눈에 띄게 빨라집니다.
>
> 캐싱 속도는 `docker-compose.yml`의 `BACKGROUND_CONCURRENCY` 값으로 조절합니다. 서버 사양이 낮다면 1~2로 낮추세요.

## 6. 외부(집 밖)에서도 접속하고 싶다면

기본 설정은 같은 네트워크에서만 접속됩니다. 외부에 열고 싶다면:

- DDNS + 리버스 프록시(Reverse Proxy)로 HTTPS를 적용하는 것을 강력히 권장합니다.
- 포트포워딩만으로 평문(HTTP) 접속을 여는 것은 권장하지 않습니다 — `PASSWORD`를 설정했더라도 암호화 없이는 그대로 노출될 수 있습니다.
- 외부에 노출할 경우 반드시 `PASSWORD`를 켜고 복잡한 값으로 설정하세요.

## 7. 지원 파일 형식

<div align="center">

`.mp4` `.mkv` `.avi` `.mov` `.webm` `.m4v` `.ts` `.wmv` `.flv` `.mpg` `.mpeg`

</div>

브라우저 자체는 mp4(H.264)/webm 재생이 가장 안정적입니다. mkv나 오래된 코덱은 브라우저에 따라 재생이 안 될 수 있어요 (h264 mp4로 변환하면 대부분 해결됩니다).

## 8. 폴더 구조

```
yamp/
├── Dockerfile
├── docker-compose.yml
├── server.js              # Express 서버, API 라우트
├── lib/
│   ├── scanner.js         # 폴더/영상 파일 탐색
│   ├── media.js            # ffprobe/ffmpeg로 재생시간·썸네일 추출
│   ├── cache.js             # 메타데이터 캐시 (JSON 파일)
│   └── store.js             # 즐겨찾기/시청기록 저장소
├── public/                 # 프론트엔드
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
└── data/                   # 실행 중 생성되는 캐시/개인 데이터 (git에는 커밋되지 않음)
```

## 9. 문제 해결

| 증상 | 해결 방법 |
|---|---|
| 영상이 하나도 안 보여요 | `docker-compose.yml`의 volume 경로가 실제 서버 경로와 맞는지 확인하세요. `docker logs yamp`에서 `미디어 경로: ...`를 확인해 실제로 마운트됐는지 점검하세요. |
| 썸네일이 안 뜨는 영상이 있어요 | 손상됐거나 특이한 코덱일 수 있습니다. 재생 자체는 시도할 수 있습니다. |
| 재생이 버벅이거나 안 돼요 | 브라우저가 해당 코덱을 지원하지 않을 가능성이 높습니다 (특히 오래된 mkv/HEVC). h264 mp4 변환을 권장합니다. |
| 비밀번호를 잊었어요 | `docker-compose.yml`의 `PASSWORD` 값을 확인/수정 후 `docker compose up -d --build`로 재시작하세요. 아예 비워두면 로그인 없이 접속됩니다. |

---

<div align="center">

## 라이선스

**MIT** — `LICENSE` 파일을 참고하세요.

</div>
