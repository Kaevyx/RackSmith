import json
import unittest
from unittest.mock import patch
import image_progress as progress
import racksmith as rs


class ImageProgressTests(unittest.TestCase):
    def test_multiple_layers_and_completion(self):
        state=progress.LayerProgress()
        self.assertEqual(state.consume({'id':'a','status':'Downloading','progressDetail':{'current':50,'total':100}})['downloadPercent'],50)
        value=state.consume({'id':'b','status':'Downloading','progressDetail':{'current':0,'total':100}})
        self.assertEqual(value['downloadedBytes'],50);self.assertEqual(value['totalBytes'],200)
        state.consume({'id':'a','status':'Download complete'})
        value=state.consume({'id':'b','status':'Downloading','progressDetail':{'current':100,'total':100}})
        self.assertEqual(value['downloadPercent'],100)
        self.assertIsNone(progress.LayerProgress().consume({'status':'Already exists','id':'cached'})['downloadPercent'])

    def test_no_error_contents_are_exposed(self):
        with self.assertRaises(rs.DeploymentError) as error:
            progress.LayerProgress().consume({'errorDetail':{'message':'private-registry-error'}})
        self.assertNotIn('private-registry-error',str(error.exception))

    def test_remote_context_uses_existing_cli(self):
        calls=[]
        with patch.dict(progress.os.environ,{'DOCKER_HOST':'ssh://example.invalid'}),patch.object(progress,'UnixConnection') as connection:
            progress.pull_image(rs.DEFAULT_IMAGE,lambda *a,**k:None,lambda:calls.append('fallback'))
            connection.assert_not_called()
        self.assertEqual(calls,['fallback'])

    def test_stream_reports_real_byte_counts(self):
        lines=[json.dumps({'id':'fixture','status':'Downloading','progressDetail':{'current':20,'total':100}}).encode()+b'\n',b'']
        with patch.dict(progress.os.environ,{'DOCKER_HOST':'unix:///fixture.sock'}),patch.object(progress,'UnixConnection') as connection:
            connection.return_value.getresponse.return_value.status=200
            connection.return_value.getresponse.return_value.readline.side_effect=lines
            reports=[]
            progress.pull_image(rs.DEFAULT_IMAGE,lambda *a,**k:reports.append((a,k)),lambda:None)
        self.assertEqual(reports[0][1]['downloadedBytes'],20)
        self.assertEqual(reports[0][1]['totalBytes'],100)
        self.assertEqual(reports[-1][1]['downloadPercent'],100)


if __name__=='__main__':unittest.main()
