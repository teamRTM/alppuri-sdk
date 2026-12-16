# SPDX-License-Identifier: AGPL-3.0-only
FROM node:22.23.1-bookworm-slim AS build
WORKDIR /src
RUN npm install --global pnpm@10.34.5
COPY . .
RUN pnpm install --frozen-lockfile \
  && pnpm build \
  && pnpm --filter @alppuri/validator deploy --prod --legacy /out

FROM node:22.23.1-bookworm-slim
LABEL org.opencontainers.image.licenses="AGPL-3.0-only"
WORKDIR /work
COPY --from=build /out /app
COPY --from=build /src/packages/standards/examples/manifest-v1/sample /examples
COPY LICENSE THIRD_PARTY_NOTICES.md /app/
USER node
ENTRYPOINT ["node", "/app/bin/alppuri-validate.js"]
