import unittest
from unittest.mock import Mock

from botocore.exceptions import ClientError

from scripts.seed_live_dynamodb import clear_seed_data, write_seed_data


def conditional_failure(operation):
    return ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, operation)


class SeedSafetyTest(unittest.TestCase):
    def test_put_preserves_unmarked_colliding_key_and_continues(self):
        table = Mock()
        table.put_item.side_effect = [conditional_failure("PutItem"), {}]
        rows = [{"userId": "collision", "isSeedDemo": True}, {"userId": "new", "isSeedDemo": True}]

        self.assertEqual(write_seed_data(table, "userId", rows), 1)
        first, second = table.put_item.call_args_list
        self.assertEqual(first.kwargs["Item"], rows[0])
        self.assertEqual(second.kwargs["Item"], rows[1])
        self.assertEqual(
            first.kwargs["ConditionExpression"].get_expression()["operator"], "OR"
        )

    def test_reset_is_paginated_and_checks_the_marker_at_delete_time(self):
        table = Mock()
        table.scan.side_effect = [
            {"Items": [{"incidentId": "no-longer-seeded"}], "LastEvaluatedKey": {"incidentId": "next"}},
            {"Items": [{"incidentId": "seeded"}]},
        ]
        table.delete_item.side_effect = [conditional_failure("DeleteItem"), {}]

        self.assertEqual(clear_seed_data(table, "incidentId"), 1)
        self.assertEqual(
            table.scan.call_args_list[1].kwargs["ExclusiveStartKey"], {"incidentId": "next"}
        )
        condition = table.delete_item.call_args.kwargs["ConditionExpression"].get_expression()
        self.assertEqual(condition["values"][0].name, "isSeedDemo")
        self.assertIs(condition["values"][1], True)

    def test_real_write_failures_are_not_treated_as_seed_collisions(self):
        table = Mock()
        table.put_item.side_effect = ClientError({"Error": {"Code": "AccessDeniedException"}}, "PutItem")
        with self.assertRaises(ClientError):
            write_seed_data(table, "userId", [{"userId": "seed", "isSeedDemo": True}])


if __name__ == "__main__":
    unittest.main()
