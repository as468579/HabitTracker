"""Run on Linux with python3 -B deploy/ubuntu/test_manage.py."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import manage


class ReleaseTests(unittest.TestCase):
    def test_unhealthy_release_restores_previous_link_and_service(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            old, new = (root / 'releases' / v for v in ('old','new'))
            old.mkdir(parents=True)
            new.mkdir()
            (root / 'current').symlink_to(old)
            starts = []
            with patch.object(manage, "service", side_effect=lambda r, a: starts.append((a, (r/'current').resolve()))), patch.object(manage, "health", side_effect=[RuntimeError("unhealthy"), None]):
                with self.assertRaisesRegex(RuntimeError, "unhealthy"):
                    manage.switch(root, new)
            self.assertEqual((root / 'current').resolve(), old)
            self.assertEqual(starts, [('restart',new),('restart',old)])

    def test_invalid_hash_never_extracts(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / 'sample'
            file.write_bytes(b"modified")
            with self.assertRaisesRegex(RuntimeError, "Hash mismatch"):
                manage.verified(file, 'a' * 64)


if __name__ == "__main__":
    unittest.main()
