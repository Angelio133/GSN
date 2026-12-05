
### 2. Build and start

```bash
docker compose up -d --build
```

### 3. Check container status

```bash
docker compose ps
```

### 4. View logs

```bash
docker compose logs -f tts-api
```

### 5. Test the API

```bash
curl http://localhost:8001/health
```

### 6. Generate audio

```bash
curl -X POST http://localhost:8001/api/tts/generate \
  -H "Content-Type: application/json" \
  -d '{"text":"Manao ahoana tompoko! Tongasoa eto Toamasina."}' \
  --output output.wav
```

### 7. Play audio

```bash
open output.wav
```

### 8. Access API documentation

```text
http://localhost:8001/docs
```

### 9. Docker commands

```bash
# Stop containers
docker compose down

# Restart
docker compose restart

# Rebuild
docker compose up -d --build

# View logs
docker compose logs -f tts-api

# Check running containers
docker compose ps
```