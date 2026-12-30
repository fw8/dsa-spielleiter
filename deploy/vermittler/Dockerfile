# Der Vermittler als kleines Image: eine gebündelte Datei, nichts vom Spiel selbst.
# Bauen aus dem Projektordner:  docker build -f deploy/vermittler/Dockerfile -t <registry>/spielleiter-vermittler:<version> .
FROM node:22-alpine AS bau
WORKDIR /bau
RUN npm install --no-save ws@^8 esbuild@^0.25
COPY src/vermittler src/vermittler
RUN npx esbuild src/vermittler/start.ts --bundle --platform=node --format=cjs --outfile=vermittler.cjs

FROM node:22-alpine
WORKDIR /app
COPY --from=bau /bau/vermittler.cjs .
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "vermittler.cjs"]
