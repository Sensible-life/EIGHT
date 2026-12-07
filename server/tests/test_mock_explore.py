import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from app import mock_explore


class ExploreMetadataTest(TestCase):
    def test_optional_metadata_and_untrusted_shapes(self):
        with TemporaryDirectory() as folder, patch.object(mock_explore, 'VIDEO_DIR', Path(folder)):
            path = Path(folder) / 'practice_one.mp4'
            path.write_bytes(b'mock')
            original_id = mock_explore.video_id(path)
            self.assertEqual(mock_explore.list_videos()[0]['title'], 'practice one')
            metadata = Path(folder) / 'metadata.json'
            metadata.write_text(json.dumps({'practice_one.mp4': {'title': 'Cover', 'creator': 'dancer', 'tags': ['Locking', '#Bass', 17]}}))
            item = mock_explore.list_videos()[0]
            self.assertEqual(item['id'], original_id)
            self.assertEqual(item['tags'], ['Locking', 'Bass'])
            self.assertEqual(item['creator'], 'dancer')
            metadata.write_text('not json')
            self.assertEqual(mock_explore.list_videos()[0]['title'], 'practice one')
            metadata.write_text(json.dumps({'practice_one.mp4': []}))
            self.assertEqual(mock_explore.list_videos()[0]['title'], 'practice one')
