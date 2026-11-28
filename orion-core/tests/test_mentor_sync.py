import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import mongomock

from src.mentor.db import ensure_indexes
from src.mentor.github_client import GitHubAuthError, RateLimitLow
from src.mentor.sync import claim_sync, is_syncing, run_sync

USER = "user-1"
OTHER = "user-2"
TOKEN = "gho_secretToken123"


def repo(name):
    return {"fullName": f"alice/{name}", "name": name, "url": f"https://github.com/alice/{name}",
            "description": "", "stars": 0, "createdAt": "2025-01-01T00:00:00Z", "pushedAt": "2026-11-01T00:00:00Z"}


class FakeGitHub:
    def __init__(self, repos, commits, readmes=None, fail_on=None, fail_with=None):
        self.repos = repos
        self.commits = commits          # {fullName: [commit, ...]}
        self.readmes = readmes or {}
        self.fail_on = fail_on          # fullName whose commits raise
        self.fail_with = fail_with
        self.since_seen = {}

    def list_repos(self):
        if self.fail_on == "repos":
            raise self.fail_with
        return self.repos

    def get_languages(self, full_name):
        return {"Python": 100}

    def get_readme(self, full_name):
        return self.readmes.get(full_name)

    def list_commits(self, full_name, author, since=None):
        self.since_seen[full_name] = since
        if full_name == self.fail_on:
            raise self.fail_with
        return self.commits.get(full_name, [])


def commit(sha, date="2026-11-10T10:00:00Z"):
    return {"sha": sha, "date": date, "message": f"{sha} title\n\nbody"}


class SyncTests(unittest.TestCase):
    def setUp(self):
        self.db = mongomock.MongoClient().db

    def sync(self, fake, **kwargs):
        return run_sync(self.db, USER, TOKEN, "alice", client_factory=lambda token: fake, **kwargs)

    def test_happy_path_stores_repos_and_commits(self):
        fake = FakeGitHub([repo("orion"), repo("empty")],
                          {"alice/orion": [commit("a"), commit("b")]},
                          readmes={"alice/orion": "# Orion"})
        status = self.sync(fake)

        self.assertEqual(status["status"], "done")
        self.assertEqual((status["repos"], status["commits"]), (2, 2))
        orion = self.db.github_repos.find_one({"userId": USER, "fullName": "alice/orion"})
        self.assertEqual(orion["readme"], "# Orion")
        self.assertEqual(orion["languages"], {"Python": 100})
        self.assertIsNone(self.db.github_repos.find_one({"fullName": "alice/empty"})["readme"])
        self.assertEqual(self.db.github_commits.count_documents({"userId": USER}), 2)
        self.assertEqual(self.db.github_commits.find_one({"sha": "a"})["repo"], "alice/orion")

    def test_resync_fetches_only_new_commits_and_never_duplicates(self):
        fake = FakeGitHub([repo("orion")], {"alice/orion": [commit("a")]})
        first = self.sync(fake)
        fake.commits["alice/orion"] = [commit("a"), commit("c")]
        self.sync(fake)

        self.assertEqual(fake.since_seen["alice/orion"], first["lastCompleteAt"])
        self.assertEqual(self.db.github_commits.count_documents({"userId": USER}), 2)

    def test_repo_made_private_or_deleted_is_forgotten(self):
        fake = FakeGitHub([repo("orion"), repo("secret")],
                          {"alice/orion": [commit("a")], "alice/secret": [commit("s")]})
        self.sync(fake)
        fake.repos = [repo("orion")]
        self.sync(fake)

        self.assertIsNone(self.db.github_repos.find_one({"fullName": "alice/secret"}))
        self.assertEqual(self.db.github_commits.count_documents({"repo": "alice/secret"}), 0)
        self.assertEqual(self.db.github_commits.count_documents({"repo": "alice/orion"}), 1)

    def test_rate_limit_keeps_what_was_stored_and_marks_partial(self):
        fake = FakeGitHub([repo("orion"), repo("big")], {"alice/orion": [commit("a")]},
                          fail_on="alice/big", fail_with=RateLimitLow("10 left"))
        status = self.sync(fake)

        self.assertEqual(status["status"], "partial")
        self.assertIn("hourly limit", status["message"])
        self.assertEqual(self.db.github_commits.count_documents({"userId": USER}), 1)

    def test_after_a_partial_sync_the_next_one_reads_full_history(self):
        fake = FakeGitHub([repo("orion")], {}, fail_on="alice/orion", fail_with=RateLimitLow("10 left"))
        self.sync(fake)
        fake.fail_on = None
        self.sync(fake)
        self.assertIsNone(fake.since_seen["alice/orion"])

    def test_revoked_token_marks_error_with_reconnect_message(self):
        fake = FakeGitHub([], {}, fail_on="repos", fail_with=GitHubAuthError("401"))
        status = self.sync(fake)
        self.assertEqual(status["status"], "error")
        self.assertEqual(status["message"], "GitHub access was revoked. Please reconnect.")

    def test_unexpected_failure_marks_error_without_leaking_details(self):
        fake = FakeGitHub([], {}, fail_on="repos", fail_with=RuntimeError(f"boom {TOKEN}"))
        status = self.sync(fake)
        self.assertEqual(status["status"], "error")
        self.assertEqual(status["message"], "Sync failed. Please try again.")

    def test_token_is_never_stored_anywhere(self):
        fake = FakeGitHub([repo("orion")], {"alice/orion": [commit("a")]})
        self.sync(fake)
        for name in self.db.list_collection_names():
            for doc in self.db[name].find():
                self.assertNotIn(TOKEN, str(doc), name)

    def test_profile_is_built_after_done_or_partial_but_not_after_error(self):
        built = []
        def build_profile(db, user_id):
            built.append(user_id)

        self.sync(FakeGitHub([repo("orion")], {}), build_profile=build_profile)
        self.sync(FakeGitHub([repo("orion")], {}, fail_on="alice/orion", fail_with=RateLimitLow("x")), build_profile=build_profile)
        self.sync(FakeGitHub([], {}, fail_on="repos", fail_with=GitHubAuthError("x")), build_profile=build_profile)
        self.assertEqual(built, [USER, USER])

    def test_a_failing_profile_build_does_not_fail_the_sync(self):
        def broken(db, user_id):
            raise RuntimeError("llm down")
        status = self.sync(FakeGitHub([repo("orion")], {}), build_profile=broken)
        self.assertEqual(status["status"], "done")

    def test_a_crashed_profile_build_is_marked_failed_not_left_building(self):
        self.db.developer_profiles.insert_one({"userId": USER, "status": "ready", "judgement": {"topSkills": ["Go"]}})
        def broken(db, user_id):
            raise RuntimeError("db hiccup")
        self.sync(FakeGitHub([repo("orion")], {}), build_profile=broken)

        profile = self.db.developer_profiles.find_one({"userId": USER})
        self.assertEqual(profile["status"], "failed")
        self.assertEqual(profile["judgement"], {"topSkills": ["Go"]})

    def test_profile_is_marked_building_before_the_sync_reports_done(self):
        profile_status_when_done = []
        real_update_one = mongomock.collection.Collection.update_one

        def spy(collection, query, update, *args, **kwargs):
            if collection.name == "github_syncs" and update.get("$set", {}).get("status") == "done":
                profile = self.db.developer_profiles.find_one({"userId": USER}) or {}
                profile_status_when_done.append(profile.get("status"))
            return real_update_one(collection, query, update, *args, **kwargs)

        with mock.patch.object(mongomock.collection.Collection, "update_one", spy):
            self.sync(FakeGitHub([repo("orion")], {}), build_profile=lambda db, user_id: None)
        self.assertEqual(profile_status_when_done, ["building"])

    def test_while_building_the_old_profile_is_kept_and_the_start_time_recorded(self):
        self.db.developer_profiles.insert_one({"userId": USER, "status": "ready", "judgement": {"topSkills": ["Go"]}})
        seen = {}
        def build_profile(db, user_id):
            seen.update(db.developer_profiles.find_one({"userId": user_id}, {"_id": 0}))

        self.sync(FakeGitHub([repo("orion")], {}), build_profile=build_profile)
        self.assertEqual(seen["status"], "building")
        self.assertEqual(seen["judgement"], {"topSkills": ["Go"]})
        self.assertIsInstance(seen["buildStartedAt"], datetime)

    def test_a_failed_sync_or_no_builder_leaves_the_profile_alone(self):
        self.db.developer_profiles.insert_one({"userId": USER, "status": "ready"})
        self.sync(FakeGitHub([], {}, fail_on="repos", fail_with=GitHubAuthError("x")), build_profile=lambda db, user_id: None)
        self.assertEqual(self.db.developer_profiles.find_one({"userId": USER})["status"], "ready")

        self.sync(FakeGitHub([repo("orion")], {}))
        self.assertEqual(self.db.developer_profiles.find_one({"userId": USER})["status"], "ready")

    def test_users_data_stays_separate(self):
        run_sync(self.db, OTHER, "t2", "bob", client_factory=lambda t: FakeGitHub([repo("bobs")], {"alice/bobs": [commit("z")]}))
        self.sync(FakeGitHub([repo("orion")], {"alice/orion": [commit("a")]}))
        self.assertEqual(self.db.github_commits.count_documents({"userId": OTHER}), 1)
        self.assertEqual(self.db.github_repos.count_documents({"userId": USER}), 1)


class IsSyncingTests(unittest.TestCase):
    def setUp(self):
        self.db = mongomock.MongoClient().db

    def test_false_when_never_synced_or_finished(self):
        self.assertFalse(is_syncing(self.db, USER))
        self.db.github_syncs.insert_one({"userId": USER, "status": "done", "startedAt": datetime.now(timezone.utc)})
        self.assertFalse(is_syncing(self.db, USER))

    def test_true_while_a_recent_sync_runs(self):
        self.db.github_syncs.insert_one({"userId": USER, "status": "syncing", "startedAt": datetime.now(timezone.utc)})
        self.assertTrue(is_syncing(self.db, USER))

    def test_a_sync_stuck_for_over_30_minutes_no_longer_blocks(self):
        old = datetime.now(timezone.utc) - timedelta(minutes=31)
        self.db.github_syncs.insert_one({"userId": USER, "status": "syncing", "startedAt": old})
        self.assertFalse(is_syncing(self.db, USER))


class ClaimSyncTests(unittest.TestCase):
    def setUp(self):
        self.db = mongomock.MongoClient().db
        ensure_indexes(self.db)

    def test_first_claim_wins_and_second_loses(self):
        self.assertTrue(claim_sync(self.db, USER))
        self.assertFalse(claim_sync(self.db, USER))
        self.assertEqual(self.db.github_syncs.count_documents({"userId": USER}), 1)
        self.assertTrue(is_syncing(self.db, USER))

    def test_claim_works_again_after_a_finished_sync(self):
        self.db.github_syncs.insert_one({"userId": USER, "status": "done", "startedAt": datetime.now(timezone.utc)})
        self.assertTrue(claim_sync(self.db, USER))

    def test_claim_takes_over_a_stuck_sync(self):
        old = datetime.now(timezone.utc) - timedelta(minutes=31)
        self.db.github_syncs.insert_one({"userId": USER, "status": "syncing", "startedAt": old})
        self.assertTrue(claim_sync(self.db, USER))

    def test_claims_are_per_user(self):
        self.assertTrue(claim_sync(self.db, USER))
        self.assertTrue(claim_sync(self.db, OTHER))


if __name__ == "__main__":
    unittest.main()
