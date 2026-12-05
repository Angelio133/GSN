import os

# Valeurs de test : aucune connexion à la base n'est ouverte par les tests unitaires
os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/test")
os.environ.setdefault("JWT_SECRET", "test-secret-test-secret-test-secret-1234")
