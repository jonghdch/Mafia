# biwha.kr 배포 (AWS 무료 티어)

EC2 한 대에 게임 서버, 웹 화면, HTTPS(Caddy)를 모두 올린다. 비용이 나가지 않게 무료 티어 범위 안에서만 만든다.

```
브라우저 ── https://biwha.kr ──▶ Caddy(443, 인증서 자동)
                                   ├─ /api/* · /matchmake/* · 웹소켓 ──▶ 게임 서버(Node, 2567)
                                   └─ 그 밖의 경로 ──▶ apps/web/dist (웹 화면)
```

- 음성 대화는 브라우저가 HTTPS에서만 마이크를 열어 주므로 HTTPS가 꼭 있어야 한다.
- 이 폴더의 파일을 서버에 그대로 복사해 쓴다: `Caddyfile`, `mafia.service`, `update.sh`.

## 바로가기

| 할 일 | 링크 |
|---|---|
| AWS 콘솔 | https://console.aws.amazon.com/ |
| 무료 티어 확인 | https://console.aws.amazon.com/billing/home#/freetier |
| 예산 알림 만들기 | https://console.aws.amazon.com/billing/home#/budgets |
| EC2 인스턴스 시작 (서울) | https://ap-northeast-2.console.aws.amazon.com/ec2/home?region=ap-northeast-2#LaunchInstances: |
| 탄력적 IP (서울) | https://ap-northeast-2.console.aws.amazon.com/ec2/home?region=ap-northeast-2#Addresses: |
| 보안 그룹 (서울) | https://ap-northeast-2.console.aws.amazon.com/ec2/home?region=ap-northeast-2#SecurityGroups: |
| 도메인 관리 (아이티이지) | https://www.iteasy.co.kr |
| Caddy 설치 문서 | https://caddyserver.com/docs/install#debian-ubuntu-raspbian |
| Node.js 설치 문서 (NodeSource) | https://github.com/nodesource/distributions |

## 0. 과금 막기 (먼저 할 것)

1. 무료 티어 확인 화면에서 계정의 무료 티어 종류를 본다.
   - 2025년 7월 이후에 만든 계정: 크레딧(최대 200달러, 6개월)을 쓰는 무료 플랜.
   - 그 전에 만든 계정: 12개월 동안 t2.micro·t3.micro 월 750시간 무료.
2. 예산 알림에서 "Zero spend budget"을 만든다. 1센트라도 청구되면 메일이 온다.
3. 콘솔 오른쪽 위 리전을 **아시아 태평양(서울) ap-northeast-2**로 바꾼다.

## 1. EC2 만들기

EC2 인스턴스 시작 화면에서:

| 항목 | 값 |
|---|---|
| 이름 | mafia |
| 이미지(AMI) | Ubuntu Server 24.04 LTS, "프리 티어 사용 가능" 표시가 있는 것 |
| 인스턴스 유형 | t3.micro (표시가 없으면 t2.micro). "프리 티어 사용 가능" 표시가 있는 것만 |
| 키 페어 | 새로 만들기 → `mafia.pem` 내려받아 보관 |
| 보안 그룹 | SSH 22 = 내 IP만, HTTP 80 = 어디서나, HTTPS 443 = 어디서나 |
| 스토리지 | gp3 20GB (무료 한도 30GB) |

- 2567 포트는 열지 않는다. Caddy가 받아서 넘긴다.
- 만든 뒤 탄력적 IP 화면에서 **할당 → 인스턴스에 연결**한다. 연결된 동안은 무료 티어의 공인 IPv4 750시간 안에서 처리된다.
- 인스턴스를 지울 때는 탄력적 IP도 **해제**한다. 연결 없이 남겨 두면 요금이 나간다.

## 2. 도메인 연결 (biwha.kr → 탄력적 IP)

biwha.kr은 아이티이지(iteasy)에 등록돼 있고 네임서버는 `ns1.ksdom.kr`, `ns2.ksdom.kr`이다. 아이티이지에 로그인해 도메인 관리의 DNS(레코드) 설정에서 다음 두 줄을 넣는다.

| 종류 | 이름 | 값 |
|---|---|---|
| A | `@` (비워 두거나 biwha.kr) | 탄력적 IP |
| A | `www` | 탄력적 IP |

- AWS Route 53으로 옮기지 않는다. 호스팅 영역이 월 0.5달러라 무료가 아니다.
- 아이티이지 화면에서 레코드를 고칠 수 없으면 Cloudflare(무료)에 도메인을 추가하고 아이티이지에서 네임서버를 Cloudflare 것으로 바꾼다. 이때 레코드는 **DNS only(회색 구름)**로 둔다. 프록시를 켜면 Caddy가 인증서를 받지 못할 수 있다.
- 연결 확인: 내 컴퓨터에서 `dig +short biwha.kr` 이 탄력적 IP를 보여 주면 된다. 몇 분에서 몇 시간 걸린다.

## 3. 서버 준비

```bash
chmod 400 mafia.pem
ssh -i mafia.pem ubuntu@<탄력적IP>

# 메모리가 1GB라 설치·빌드 중 멈추지 않게 스왑 2GB
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Node 22, git, pnpm
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git
sudo corepack enable pnpm

# Caddy
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy
```

## 4. 코드 받고 빌드

```bash
cd ~ && git clone https://github.com/jonghdch/Mafia.git && cd Mafia
pnpm install --frozen-lockfile
VITE_SERVER_URL=https://biwha.kr pnpm --filter @mafia/web build
mkdir -p ~/data
```

## 5. 비밀값 (서버에서 직접)

OpenAI 키는 저장소나 대화에 남기지 않고 서버에서만 만든다.

```bash
sudo install -m 600 /dev/null /etc/mafia.env
sudo nano /etc/mafia.env      # OPENAI_API_KEY=... 한 줄 넣고 저장
```

키가 없어도 서버는 뜬다. 그때 AI 플레이어는 임시 봇, 조사 판정과 채점은 낱말 비교로 돈다.

## 6. 게임 서버와 Caddy 켜기

```bash
sudo cp ~/Mafia/deploy/mafia.service /etc/systemd/system/mafia.service
sudo systemctl daemon-reload && sudo systemctl enable --now mafia
journalctl -u mafia -n 20      # "mafia server listening" 이 보이면 성공

chmod o+x /home/ubuntu         # Caddy 가 웹 화면 파일을 읽을 수 있게
sudo cp ~/Mafia/deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

2단계의 DNS가 연결된 뒤에 Caddy를 켜야 인증서를 받는다. 브라우저에서 https://biwha.kr 을 열어 첫 화면이 보이면 끝이다.

## 7. 업데이트

```bash
cd ~/Mafia && ./deploy/update.sh
```

## 점검과 문제 해결

| 증상 | 확인 |
|---|---|
| 사이트가 안 열림 | `sudo systemctl status caddy`, `journalctl -u caddy -n 50` (인증서 오류면 DNS·80/443 포트 확인) |
| 방 목록·입장이 안 됨 | `sudo systemctl status mafia`, `journalctl -u mafia -n 50` |
| 빌드 중 멈춤 | 스왑이 켜졌는지 `free -h` |
| 음성이 안 됨 | https 주소로 들어왔는지. 회사·학교망은 TURN 서버가 없어 안 될 수 있음 |

## 백업

계정, 사건 일지, 저장한 판이 모두 `~/data/replays.sqlite` 한 파일에 있다. 인스턴스를 지우면 함께 사라지니 가끔 내려받는다.

```bash
scp -i mafia.pem ubuntu@<탄력적IP>:~/data/replays.sqlite ./replays-$(date +%F).sqlite
```

## 서버에 없는 것

- AI 사진(`apps/web/public/ai/`)과 배경 이미지(`apps/web/public/bg/`)는 라이선스 문제로 git에 없어서 서버에서는 보이지 않는다. 화면은 깨지지 않는다.
- 비밀번호 재설정 메일은 아직 보내지 않는다(서버 로그에만 남음).
