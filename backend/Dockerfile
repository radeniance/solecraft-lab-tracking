FROM golang:1.24-alpine AS builder

WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /solecraft-api ./cmd/api

FROM alpine:3.20
RUN apk --no-cache add ca-certificates tzdata
WORKDIR /app

COPY --from=builder /solecraft-api /app/solecraft-api
COPY --from=builder /app/migrations /app/migrations

ENV APP_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["/app/solecraft-api"]
