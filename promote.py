"""Auto promote/demote. Score = mean(C_L_R2, C_D_R2) on test, stored as run metric 'score'.
Strictly better than the current champion -> new version becomes 'champion', old one is demoted to 'previous'
(kept for rollback). Otherwise the new version is tagged 'rejected' and champion is untouched."""
from mlflow.tracking import MlflowClient


def score_of(client: MlflowClient, name: str, version: int) -> float:
    return client.get_run(client.get_model_version(name, str(version)).run_id).data.metrics["score"]


def promote_if_better(client: MlflowClient, name: str, version: int) -> str:
    aliases = client.get_registered_model(name).aliases
    champ = aliases.get("champion")
    new = score_of(client, name, version)
    if champ is None or new > score_of(client, name, int(champ)):
        if champ is not None:
            client.set_registered_model_alias(name, "previous", str(champ))  # demote
        client.set_registered_model_alias(name, "champion", str(version))
        return f"v{version} PROMOTED (score {new:.4f})" + ("" if champ is None else f", v{champ} demoted to 'previous'")
    client.set_registered_model_alias(name, "rejected", str(version))  # latest rejected challenger only
    return f"v{version} REJECTED (score {new:.4f} <= champion v{champ} {score_of(client, name, int(champ)):.4f})"
