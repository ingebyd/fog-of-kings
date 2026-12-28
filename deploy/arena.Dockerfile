FROM node:24-alpine AS board
WORKDIR /web
COPY web/package*.json ./
RUN npm ci --include=dev --ignore-scripts --no-fund --no-audit
COPY web/index.html web/style.css ./
COPY web/src ./src
COPY web/art ./art
COPY web/archer ./archer
COPY web/hussar ./hussar
COPY web/halberdier ./halberdier
COPY web/janissary ./janissary
COPY web/pancerny ./pancerny
COPY web/sipahi ./sipahi

FROM golang:1.27-alpine AS build
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY engine ./engine
COPY internal ./internal
COPY cmd/arena ./cmd/arena
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /arena ./cmd/arena

FROM scratch
COPY --from=board /web /web
COPY site /site
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /arena /arena
USER 65532:65532
EXPOSE 8091
ENTRYPOINT ["/arena"]
CMD ["-listen=:8091", "-db=/data/lastenclave.sqlite"]
