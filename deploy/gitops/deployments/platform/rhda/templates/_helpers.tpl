{{- define "rhda.labels" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/part-of: rhda
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
{{- end -}}
