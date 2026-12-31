// 첫 화면의 갈래와 노선 순서다. 노선 색은 global.css에 있다.
// 읽는 순서가 날짜순과 다른 시리즈만 order에 글 순서를 적는다.
export const series = {
  'cloud-native': {
    area: 'Infra',
    name: '클라우드 네이티브 이해와 실습',
    order: [
      'cloud-basics', 'cloud-services', 'cloud-native-basics', 'container-docker', 'container-internals',
      'kubernetes-basics', 'container-platform-architecture', 'iaas-kubernetes-install',
      'container-platform-hands-on', 'cloud-adoption-korea', 'cloud-native-principles',
      'msa-1-ddd-bounded-context', 'msa-2-distributed-patterns', 'kubernetes-1-node-namespace',
      'kubernetes-2-pod-deployment', 'kubernetes-3-service-ingress', 'kubernetes-4-volume',
      'kubernetes-5-statefulset-daemonset', 'kubernetes-6-configmap-secret', 'kubernetes-7-job-cronjob',
      'kubernetes-8-networkpolicy-rbac',
    ],
  },
  cicd: {
    area: 'Infra',
    name: 'Spring Boot 프로젝트 CI/CD 구축',
    order: ['cicd-4-ec2', 'cicd-3-github-actions', 'cicd-8-swap-memory'],
  },
  eks: {
    area: 'Infra',
    name: '[ArchiPedia] EKS 배포와 운영',
    order: [
      'eks-1-namespace-permission', 'eks-docker-image', 'eks-2-kustomize', 'eks-3-requests-limits',
      'eks-4-probe-rolling-update', 'eks-graceful-shutdown', 'eks-5-gitops-argocd', 'eks-6-local-jenkins',
      'eks-7-self-hosted-runner', 'eks-8-db-migration', 'eks-9-prometheus', 'eks-10-grafana', 'eks-11-troubleshooting',
    ],
  },
  'spring-boot': { area: 'Dev', name: '스프링부트 실행 과정' },
  java: { area: 'Dev', name: 'Java' },
  solvesync: { area: 'Dev', name: '[SolveSync] 서비스 구현과 개선' },
  realtime: { area: 'Dev', name: '[ArchiPedia] 실시간 알림' },
  backend: { area: 'Dev', name: '[ArchiPedia] 백엔드 설계' },
  database: {
    area: 'CS',
    name: '관계형 데이터베이스',
    order: [
      'rdbms-concepts', 'sql-practice', 'database-index', 'postgresql-query-plan', 'query-plan-scan-join',
      'query-plan-sort-aggregate', 'query-plan-slow-query', 'transaction-serializability',
      'isolation-and-concurrency', 'lock-2pl-deadlock', 'mvcc-snapshot-isolation', 'wal-recovery',
      'plpgsql', 'pgvector',
    ],
  },
  os: { area: 'CS', name: 'OS', order: ['os-process-scheduling', 'virtual-memory', 'os-tlb-page-replacement'] },
  network: { area: 'CS', name: '네트워크' },
  rag: {
    area: 'AI',
    name: 'RAG',
    order: [
      'rag-pipeline', 'rag-chunking', 'rag-hybrid-search', 'rag-grounded-generation', 'rag-evaluation',
      'self-corrective-agentic-rag', 'rag-production-architecture',
    ],
  },
  ai: {
    area: 'AI',
    name: 'AI',
    order: [
      'statistics-for-ai', 'context-engineering', 'before-transformer', 'transformer', 'llm-training',
      'data-analysis-pipeline', 'tool-calling-agent-mcp', 'ai-agent-mcp', 'spring-ai-advisor',
    ],
  },
} satisfies Record<string, { area: 'Infra' | 'Dev' | 'CS' | 'AI'; name: string; order?: string[] }>;
