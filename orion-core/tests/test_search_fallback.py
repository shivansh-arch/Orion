import importlib
import os
import unittest
from unittest.mock import patch

import src.tools.search as search


class SearchWithoutExaKeyTests(unittest.TestCase):
    """The deployed core has no Exa key: search must fall back to Wikipedia."""

    def tearDown(self):
        importlib.reload(search)  # back to this machine's own settings

    def reload_without_key(self):
        env = {k: v for k, v in os.environ.items() if k != "EXA_API_KEY"}
        # load_dotenv would put a local .env key back; the server has no .env.
        with patch.dict(os.environ, env, clear=True), patch("dotenv.load_dotenv"):
            return importlib.reload(search)

    def test_module_imports_without_exa_key(self):
        module = self.reload_without_key()
        self.assertIsNone(module.exa)

    def test_search_without_exa_key_uses_wikipedia(self):
        module = self.reload_without_key()
        with patch.object(module, "simple_search", return_value="wiki") as wiki, \
                patch.object(module, "deep_search") as deep:
            self.assertEqual(module.search("python"), "wiki")
        wiki.assert_called_once_with("python")
        deep.assert_not_called()


if __name__ == "__main__":
    unittest.main()
