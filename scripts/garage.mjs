// 로컬 S3 호환 서버 Garage(docker-compose.yml 의 test-s3, s3)에 노드 배치, 버킷 둘, 버킷별 키를 만든다.
// R2 처럼 개발용과 출시용 버킷을 나누고, 키마다 자기 버킷 하나만 읽고 쓰게 한다(T9 D23 의 로컬 몫).
// 키 값은 이 컨테이너에서만 쓰는 로컬 값이다. 실제 R2 키는 저장소에 두지 않는다.

export const GARAGE_BUCKETS = {
  dev: {
    bucket: "nuno-dev",
    keyName: "nuno-dev-key",
    accessKeyId: "GK6e756e6f2d6465762d6b6579",
    secretAccessKey: "6e756e6f2d6465762d6c6f63616c2d7365637265742d30303030303030303031",
  },
  release: {
    bucket: "nuno-release",
    keyName: "nuno-release-key",
    accessKeyId: "GK6e756e6f2d72656c2d6b6579",
    secretAccessKey: "6e756e6f2d72656c2d6c6f63616c2d7365637265742d30303030303030303031",
  },
};

/**
 * `garage(args)` 는 그 컨테이너 안에서 `/garage <args>` 를 돌려 출력을 돌려주는 함수다.
 * 이미 노드를 배치했으면 아무것도 하지 않는다(개발용 Garage 는 볼륨에 남는다).
 */
export function setupGarage(garage) {
  // 노드 배치 전에는 버킷 목록도 오류다. 배치 판이 0 이 아니면 이미 만든 것으로 본다.
  if (!/layout version: 0\b/.test(garage(["layout", "show"]))) return;
  const node = garage(["node", "id", "-q"]).trim().split("@")[0];
  garage(["layout", "assign", "-z", "local", "-c", "1G", node]);
  garage(["layout", "apply", "--version", "1"]);
  for (const target of Object.values(GARAGE_BUCKETS)) {
    garage([
      "key",
      "import",
      "--yes",
      "-n",
      target.keyName,
      target.accessKeyId,
      target.secretAccessKey,
    ]);
    garage(["bucket", "create", target.bucket]);
    garage([
      "bucket",
      "allow",
      "--read",
      "--write",
      "--owner",
      target.bucket,
      "--key",
      target.keyName,
    ]);
  }
}

/** R2 어댑터에 넘길 환경 변수. 개발 버킷 하나를 쓴다. */
export const r2Env = (endpoint, target = GARAGE_BUCKETS.dev) => ({
  NUNO_STORAGE: "r2",
  NUNO_R2_ENDPOINT: endpoint,
  NUNO_R2_BUCKET: target.bucket,
  NUNO_R2_ACCESS_KEY_ID: target.accessKeyId,
  NUNO_R2_SECRET_ACCESS_KEY: target.secretAccessKey,
});
