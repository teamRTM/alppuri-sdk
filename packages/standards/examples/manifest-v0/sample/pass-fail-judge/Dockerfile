# 표본 더미 구현. 표준 라이브러리 http.server 로 POST /invoke 에 고정 응답을 준다.
# base 는 linux/amd64 의 platform manifest digest 로 고정한다(태그는 내용을 고정하지 못하고,
# 자격 없는 빌드 컨테이너의 캐시 키가 platform digest 다).
FROM python:3.12-slim@sha256:44ff437bba879d4941b710a369a8f19266aea34b29002807f0c487fabc9eec9b
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY app.py rules.json ./
USER 65534:65534
EXPOSE 8080
CMD ["python", "app.py"]
