# CAGE FIGHT 온라인 서버

1인칭 격투 게임과 온라인 1대1 대전 서버예요. 외부 패키지 없이 Node.js만으로 돌아가요.

## 들어 있는 파일

- `server.js`: 게임 페이지 제공, 빠른 매칭, 방 코드, 두 선수 사이 메시지 중계
- `public/index.html`: 게임 (싱글 모드와 강화, 온라인 대전)
- `package.json`: Render가 서버를 실행할 때 쓰는 설정

## Render에 올리는 방법

1. **GitHub에 올리기**
   GitHub에서 New repository로 새 저장소를 만들어요 (이름 예: `cage-fight`).
   "uploading an existing file"을 눌러, 압축을 푼 폴더 안의 파일과 `public` 폴더를 통째로 끌어다 놓고 Commit changes를 눌러요.
   저장소 맨 위에 `server.js`, `package.json`, `public/` 이 바로 보여야 해요.

2. **Render에서 서버 만들기**
   Render 대시보드에서 New → Web Service를 누르고 GitHub 저장소를 연결해요.
   - Language(Runtime): Node
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance Type: Free

   Deploy를 누르고 로그에 `CAGE FIGHT server listening`이 나오면 완료예요.

3. **접속하기**
   Render가 준 주소(예: `https://cage-fight.onrender.com`)를 열고 메뉴에서 "온라인 대전"을 눌러요.
   이 주소를 친구에게 보내면 같이 할 수 있어요.

## 알아 둘 점

- 무료 요금제는 15분 동안 아무도 없으면 서버가 잠들어요. 다음 사람이 들어오면 깨어나는 데 1분쯤 걸려요.
- 강화와 싱글 기록은 각자의 브라우저에 저장돼요. 온라인 대전은 강화와 상관없이 모두 같은 능력치로 싸워요.
- GitHub의 파일을 고치면 Render가 자동으로 다시 배포해요.

## 내 컴퓨터에서 먼저 해 보기 (선택)

Node.js 18 이상이 설치돼 있다면 이 폴더에서:

```
npm start
```

그다음 브라우저에서 `http://localhost:3000` 을 창 두 개로 열면 혼자서 두 명 대전을 시험해 볼 수 있어요.
