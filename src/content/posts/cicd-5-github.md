---
title: "GitHub에서 수행한 작업"
date: 2026-05-04T19:06:27.512+09:00
series: cicd
description: "배포에 필요한 GitHub Secrets 등록과 GHCR 접근 권한 설정."
---

이 CI/CD가 동작하려면 GitHub Repository에서도 몇 가지 설정이 필요하다.

---


## GitHub Secrets 등록

Repository Settings에서 다음 Secrets를 등록했다.

- `EC2_HOST`
- `EC2_USER`
- `EC2_SSH_KEY`
- `GHCR_USERNAME`
- `GHCR_PAT`

경로는 다음과 같다.

```text
Repository
  → Settings
  → Secrets and variables
  → Actions
  → New repository secret
```

각 Secret의 의미는 다음과 같다.

```text
EC2_HOST
→ EC2 퍼블릭 IP 또는 도메인

EC2_USER
→ EC2 SSH 접속 사용자 (Ubuntu 기준 ubuntu)

EC2_SSH_KEY
→ EC2 접속용 private key 전체 내용

GHCR_USERNAME
→ GHCR 로그인에 사용할 GitHub 계정명

GHCR_PAT
→ EC2에서 GHCR 이미지를 pull하기 위한 Personal Access Token
```

`EC2_SSH_KEY`를 등록할 때는 private key 파일 내용을 그대로 넣어야 한다.

```text
-----BEGIN OPENSSH PRIVATE KEY-----
...
-----END OPENSSH PRIVATE KEY-----
```

이 값을 코드에 직접 작성하면 안 되기 때문에 GitHub Secrets를 사용했다.

---

## GHCR 접근 권한

GitHub Actions에서 GHCR에 이미지를 push할 때는 `GITHUB_TOKEN`을 사용한다.

```yaml
password: ${{ secrets.GITHUB_TOKEN }}
```

`GITHUB_TOKEN`은 GitHub Actions에서 자동으로 제공되므로 직접 등록할 필요가 없다. 하지만 EC2는 GitHub Actions 내부 환경이 아니기 때문에 `GITHUB_TOKEN`을 사용할 수 없다. 따라서 EC2가 GHCR에서 private image를 pull하기 위해 별도의 Personal Access Token을 발급하고, 이를 `GHCR_PAT`로 등록했다. GHCR은 PAT 가운데 classic만 받는다. 이미지를 내려받는 데는 `read:packages` 권한이면 충분하므로 그 권한만 주는 것이 안전하다.

정리하면 다음과 같다.

```text
GitHub Actions
→ GHCR에 이미지 push
→ GITHUB_TOKEN 사용

EC2
→ GHCR에서 이미지 pull
→ GHCR_PAT 사용
```

---
