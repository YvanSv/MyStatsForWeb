import { useLanguage } from "@/app/context/languageContext";
import { Clock, Play } from "lucide-react";
import { IconSwitch } from "@/app/components/small_elements/IconSwitch";

interface MetricSwitchProps {
  value: 'streams' | 'minutes';
  onChange: (newValue: 'streams' | 'minutes') => void;
}

export const MetricSwitch = ({ value, onChange }: MetricSwitchProps) => {
  const { t } = useLanguage();
  return (
    <IconSwitch value={value} onChange={onChange} options={[
      { value: "minutes", label: t.dashboard.metricMinutes, icon: <Clock size={16}/> },
      { value: "streams", label: t.dashboard.metricStreams, icon: <Play size={16}/> },
    ]}/>
  );
};
