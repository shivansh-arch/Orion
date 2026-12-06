import os
import subprocess
import sys
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from api.server import app

CORE_DIR = Path(__file__).resolve().parents[1]
# The deployed core has no .env, so the child skips load_dotenv.
IMPORT_SERVER = "import dotenv; dotenv.load_dotenv = lambda *a, **k: False; import api.server"


class ServerStartupTests(unittest.TestCase):
    def test_refuses_to_start_without_mongo_uri(self):
        # Otherwise it starts fine and every sync fails later with a 500.
        env = {k: v for k, v in os.environ.items() if k != "MONGO_URI"}
        env["ORION_INTERNAL_KEY"] = "startup-test-key"
        result = subprocess.run([sys.executable, "-c", IMPORT_SERVER], cwd=CORE_DIR, env=env,
                                capture_output=True, text=True, timeout=120)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("MONGO_URI is missing", result.stderr)

    def test_api_docs_are_not_public(self):
        client = TestClient(app)
        for path in ("/docs", "/redoc", "/openapi.json"):
            self.assertEqual(client.get(path).status_code, 404, path)


if __name__ == "__main__":
    unittest.main()
