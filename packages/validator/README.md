# @alppuri/validator

알뿌리 표준 검사기입니다. 라이선스는 AGPL-3.0-only 입니다. 사용법은 [맨 위 README](../../README.md)에 있습니다.

라이브러리로 쓸 때는 `runValidation` 이 진입점입니다.

```ts
import { nodeFileSource, runValidation } from '@alppuri/validator';

const log = runValidation({ files: nodeFileSource('./my-model'), revision: 'abc1234' });
```

JSON 로그의 형식은 [`schemas/validation-log.schema.json`](schemas/validation-log.schema.json)에 있습니다.
로그에는 검출된 시크릿이나 개인정보의 값 자체를 담지 않습니다. 8 MiB 를 넘는 파일과 바이너리는 본문을 읽지 않고,
그 사실을 `scanSkipped` 에 남깁니다.
